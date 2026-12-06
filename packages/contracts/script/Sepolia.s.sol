// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {DXAToken} from "../src/DXAToken.sol";
import {TestUSD} from "../src/TestUSD.sol";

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

interface IPositionManager {
    function initializePool(PoolKey calldata key, uint160 sqrtPriceX96) external payable returns (int24);
    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable;
}

interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

interface IPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

/// @notice Ethereum Sepolia only. Step 1 deploys DXA and a worthless test
///         stablecoin and opens a Uniswap v4 pool. Step 2 (Swap) runs one swap
///         with a minimum-output guard. The 0.10 starting price is an arbitrary
///         test parameter, not an exchange rate.
///
///   forge script script/Sepolia.s.sol:Deploy --rpc-url $SEPOLIA_RPC_URL --broadcast
///   forge script script/Sepolia.s.sol:Swap   --rpc-url $SEPOLIA_RPC_URL --broadcast
contract Base is Script {
    // https://developers.uniswap.org/docs/protocols/v4/deployments (Sepolia)
    IPositionManager constant POSM = IPositionManager(0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4);
    IUniversalRouter constant ROUTER = IUniversalRouter(0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b);
    IPermit2 constant PERMIT2 = IPermit2(0x000000000022D473030F116dDEE9F6B43aC78BA3);

    uint256 constant SEPOLIA = 11155111;

    function _guard() internal view {
        require(block.chainid == SEPOLIA || block.chainid == 31337, "Sepolia only");
    }

    function _key(address dxa, address usd) internal pure returns (PoolKey memory k, bool dxaIsZero) {
        dxaIsZero = dxa < usd;
        k = PoolKey(dxaIsZero ? dxa : usd, dxaIsZero ? usd : dxa, 3000, 60, address(0));
    }

    function _approve(address token, address spender) internal {
        IERC20(token).approve(address(PERMIT2), type(uint256).max);
        PERMIT2.approve(token, spender, type(uint160).max, uint48(block.timestamp + 1 hours));
    }
}

contract Deploy is Base {
    uint256 constant DXA_LIQUIDITY = 100_000e18;
    uint256 constant USD_LIQUIDITY = 10_000e6;

    function run() external {
        _guard();
        uint256 pk = vm.envUint("SEPOLIA_DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(pk);

        vm.startBroadcast(pk);
        DXAToken dxa = new DXAToken(10_000_000e18, 1 days, vm.envAddress("SEPOLIA_ADMIN_ADDRESS"), deployer, deployer);
        TestUSD usd = new TestUSD(deployer);
        dxa.issue(deployer, DXA_LIQUIDITY + 5_000e18, keccak256("sepolia-pool-and-first-swap"));
        usd.mint(deployer, USD_LIQUIDITY);
        PoolKey memory key = _openPool(address(dxa), address(usd), deployer);
        vm.stopBroadcast();

        console2.log("DXA            ", address(dxa));
        console2.log("Test USD       ", address(usd));
        console2.log("currency0      ", key.currency0);
        console2.log("currency1      ", key.currency1);
    }

    function _openPool(address dxa, address usd, address lp) internal returns (PoolKey memory key) {
        bool dxaIsZero;
        (key, dxaIsZero) = _key(dxa, usd);
        (uint256 a0, uint256 a1) = dxaIsZero ? (DXA_LIQUIDITY, USD_LIQUIDITY) : (USD_LIQUIDITY, DXA_LIQUIDITY);
        POSM.initializePool(key, uint160(Math.sqrt(Math.mulDiv(a1, 1 << 192, a0))));

        _approve(dxa, address(POSM));
        _approve(usd, address(POSM));
        // MINT_POSITION, SETTLE_PAIR, full range
        bytes memory actions = abi.encodePacked(uint8(0x02), uint8(0x0d));
        bytes[] memory params = new bytes[](2);
        params[0] = _mintParams(key, a0, a1, lp);
        params[1] = abi.encode(key.currency0, key.currency1);
        POSM.modifyLiquidities(abi.encode(actions, params), block.timestamp + 600);
    }

    function _mintParams(PoolKey memory key, uint256 a0, uint256 a1, address lp) internal pure returns (bytes memory) {
        uint256 liquidity = (Math.sqrt(a0 * a1) * 99) / 100;
        return abi.encode(key, int24(-887220), int24(887220), liquidity, uint128(a0), uint128(a1), lp, bytes(""));
    }
}

contract Swap is Base {
    function run() external {
        _guard();
        uint256 pk = vm.envUint("SEPOLIA_DEPLOYER_PRIVATE_KEY");
        address dxa = vm.envAddress("DXA_ADDRESS");
        address usd = vm.envAddress("TUSD_ADDRESS");
        uint128 amountIn = uint128(vm.envUint("SWAP_DXA_WEI"));
        uint128 minOut = uint128(vm.envUint("SWAP_MIN_OUT"));

        (PoolKey memory key, bool dxaIsZero) = _key(dxa, usd);
        // SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL
        bytes memory actions = abi.encodePacked(uint8(0x06), uint8(0x0c), uint8(0x0f));
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(ExactInputSingleParams(key, dxaIsZero, amountIn, minOut, ""));
        params[1] = abi.encode(dxa, uint256(amountIn));
        params[2] = abi.encode(usd, uint256(minOut));
        bytes memory commands = abi.encodePacked(uint8(0x10)); // V4_SWAP
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(actions, params);

        vm.startBroadcast(pk);
        _approve(dxa, address(ROUTER));
        ROUTER.execute(commands, inputs, block.timestamp + 600);
        vm.stopBroadcast();
    }
}
