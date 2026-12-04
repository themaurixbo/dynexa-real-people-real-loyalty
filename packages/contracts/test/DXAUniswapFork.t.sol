// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console2} from "forge-std/Test.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {DXAToken} from "../src/DXAToken.sol";
import {MockUSDC} from "../src/test/MockUSDC.sol";

struct PoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

struct ExactInputSingleParams {
    PoolKey poolKey;
    bool zeroForOne;
    uint128 amountIn;
    uint128 amountOutMinimum;
    bytes hookData;
}

struct QuoteParams {
    PoolKey poolKey;
    bool zeroForOne;
    uint128 exactAmount;
    bytes hookData;
}

interface IPositionManager {
    function initializePool(PoolKey calldata key, uint160 sqrtPriceX96) external payable returns (int24);
    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable;
    function nextTokenId() external view returns (uint256);
}

interface IQuoter {
    function quoteExactInputSingle(QuoteParams memory p) external returns (uint256, uint256);
}

interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

interface IPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

/// @notice DXA / MOCK USDC against the real Uniswap v4 contracts, on a local fork
///         of Ethereum Sepolia. Nothing is broadcast. The 0.10 price is an
///         arbitrary test parameter, not an exchange rate.
///         Run: SEPOLIA_RPC_URL=... forge test --match-contract Fork -vv
contract DXAUniswapForkTest is Test {
    // https://developers.uniswap.org/docs/protocols/v4/deployments (Sepolia)
    IPositionManager constant POSM = IPositionManager(0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4);
    IQuoter constant QUOTER = IQuoter(0x68aFa8b853cAa7a2D40B0F6AEE5C4DbC147C8244);
    IUniversalRouter constant ROUTER = IUniversalRouter(0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b);
    IPermit2 constant PERMIT2 = IPermit2(0x000000000022D473030F116dDEE9F6B43aC78BA3);

    DXAToken dxa;
    MockUSDC musdc;
    PoolKey key;
    bool dxaIsZero;
    address lp = makeAddr("liquidity-provider");
    address company = makeAddr("importer");

    function setUp() public {
        string memory rpc = vm.envOr("SEPOLIA_RPC_URL", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);

        // Salted: Foundry's default addresses are already used on public testnets,
        // and a leftover pool there would silently keep its own price.
        bytes32 salt = keccak256("dynexa-agentic-markets-fork");
        dxa = new DXAToken{salt: salt}(
            10_000_000e18, 1 days, makeAddr("admin"), address(this), address(this)
        );
        musdc = new MockUSDC{salt: salt}();
        dxaIsZero = address(dxa) < address(musdc);
        key = PoolKey(
            dxaIsZero ? address(dxa) : address(musdc),
            dxaIsZero ? address(musdc) : address(dxa),
            3000,
            60,
            address(0)
        );

        dxa.issue(lp, 100_000e18, "fork-lp");
        dxa.issue(company, 5_000e18, "fork-company");
        musdc.mint(lp, 10_000e6);

        _initializeAndAddLiquidity(100_000e18, 10_000e6);
    }

    function _approve(address who, address token, address spender) internal {
        vm.startPrank(who);
        IERC20(token).approve(address(PERMIT2), type(uint256).max);
        PERMIT2.approve(token, spender, type(uint160).max, uint48(block.timestamp + 1 hours));
        vm.stopPrank();
    }

    function _initializeAndAddLiquidity(uint256 dxaAmount, uint256 usdAmount) internal {
        (uint256 a0, uint256 a1) = dxaIsZero ? (dxaAmount, usdAmount) : (usdAmount, dxaAmount);
        int24 tick = POSM.initializePool(key, uint160(Math.sqrt((a1 << 192) / a0)));
        assertTrue(tick != type(int24).max, "pool already existed");

        _approve(lp, address(dxa), address(POSM));
        _approve(lp, address(musdc), address(POSM));

        // MINT_POSITION, SETTLE_PAIR — full range
        bytes memory actions = abi.encodePacked(uint8(0x02), uint8(0x0d));
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(
            key,
            int24(-887220),
            int24(887220),
            (Math.sqrt(a0 * a1) * 99) / 100,
            uint128(a0),
            uint128(a1),
            lp,
            bytes("")
        );
        params[1] = abi.encode(key.currency0, key.currency1);
        vm.prank(lp);
        POSM.modifyLiquidities(abi.encode(actions, params), block.timestamp + 60);
    }

    function _swapData(uint128 amountIn, uint128 minOut)
        internal
        view
        returns (bytes memory commands, bytes[] memory inputs)
    {
        // SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL
        bytes memory actions = abi.encodePacked(uint8(0x06), uint8(0x0c), uint8(0x0f));
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(ExactInputSingleParams(key, dxaIsZero, amountIn, minOut, ""));
        params[1] = abi.encode(address(dxa), uint256(amountIn));
        params[2] = abi.encode(address(musdc), uint256(minOut));
        commands = abi.encodePacked(uint8(0x10)); // V4_SWAP
        inputs = new bytes[](1);
        inputs[0] = abi.encode(actions, params);
    }

    function testFork_quoteThenSwap() public {
        uint128 amountIn = 5_000e18;
        (uint256 quoted,) =
            QUOTER.quoteExactInputSingle(QuoteParams(key, dxaIsZero, amountIn, ""));
        uint128 minOut = uint128((quoted * 99) / 100);

        _approve(company, address(dxa), address(ROUTER));
        (bytes memory commands, bytes[] memory inputs) = _swapData(amountIn, minOut);
        vm.prank(company);
        ROUTER.execute(commands, inputs, block.timestamp + 60);

        assertEq(dxa.balanceOf(company), 0);
        assertEq(musdc.balanceOf(company), quoted, "executed amount matches the quote");
        console2.log("DXA in (wei)      ", uint256(amountIn));
        console2.log("MOCK USDC quoted  ", quoted);
        console2.log("MOCK USDC minimum ", uint256(minOut));
    }

    function testFork_swapRevertsBelowMinimum() public {
        uint128 amountIn = 5_000e18;
        (uint256 quoted,) =
            QUOTER.quoteExactInputSingle(QuoteParams(key, dxaIsZero, amountIn, ""));

        _approve(company, address(dxa), address(ROUTER));
        (bytes memory commands, bytes[] memory inputs) = _swapData(amountIn, uint128(quoted + 1));
        vm.expectRevert();
        vm.prank(company);
        ROUTER.execute(commands, inputs, block.timestamp + 60);
        assertEq(dxa.balanceOf(company), amountIn, "nothing moved");
    }
}
