// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Stand-in stablecoin for the Sepolia testnet pool. It has no value
///         and no backing; it exists only so DXA has a counterpart to trade
///         against. Six decimals like USDC; only the owner can mint.
contract TestUSD is ERC20, Ownable {
    constructor(address owner_) ERC20("DYNEXA Test USD (no value)", "tUSD") Ownable(owner_) {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}
