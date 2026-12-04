// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Capped} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Capped.sol";
import {AccessControlDefaultAdminRules} from
    "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";

/// @title Dynexas (DXA)
/// @notice Plain transferable ERC-20 with a hard cap and role-gated issuance.
///         No transfer fees, blocklists, rebasing or upgrade proxy, so any AMM
///         can hold it. The token carries no redemption right: the Bs 1
///         reference is a commercial value inside the DYNEXA network and is not
///         enforced or promised on-chain.
contract DXAToken is ERC20, ERC20Burnable, ERC20Capped, AccessControlDefaultAdminRules {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    bool public issuancePaused;
    uint256 public totalIssued;
    mapping(bytes32 => bool) public issuanceUsed;

    event Issued(address indexed to, uint256 amount, bytes32 indexed issuanceRef);
    event IssuancePausedSet(bool paused, address indexed by);

    error AdminCannotIssue();
    error IssuanceIsPaused();
    error MissingReference();
    error ReferenceUsed(bytes32 issuanceRef);

    /// @param cap_       hard supply cap, 18 decimals
    /// @param adminDelay seconds an admin handover must wait
    /// @param admin      manages roles; must not be the issuer
    /// @param minter     the only account that can issue
    /// @param guardian   can pause issuance (never transfers)
    constructor(uint256 cap_, uint48 adminDelay, address admin, address minter, address guardian)
        ERC20("Dynexas", "DXA")
        ERC20Capped(cap_)
        AccessControlDefaultAdminRules(adminDelay, admin)
    {
        if (admin == minter) revert AdminCannotIssue();
        _grantRole(MINTER_ROLE, minter);
        _grantRole(GUARDIAN_ROLE, guardian);
    }

    /// @notice Issue DXA against an off-chain record. Each reference works once.
    function issue(address to, uint256 amount, bytes32 issuanceRef) external onlyRole(MINTER_ROLE) {
        if (issuancePaused) revert IssuanceIsPaused();
        if (issuanceRef == bytes32(0)) revert MissingReference();
        if (issuanceUsed[issuanceRef]) revert ReferenceUsed(issuanceRef);
        issuanceUsed[issuanceRef] = true;
        totalIssued += amount;
        _mint(to, amount);
        emit Issued(to, amount, issuanceRef);
    }

    function setIssuancePaused(bool paused) external onlyRole(GUARDIAN_ROLE) {
        issuancePaused = paused;
        emit IssuancePausedSet(paused, msg.sender);
    }

    /// @notice DXA removed from supply by its holders.
    function totalBurned() external view returns (uint256) {
        return totalIssued - totalSupply();
    }

    function _update(address from, address to, uint256 value)
        internal
        override(ERC20, ERC20Capped)
    {
        super._update(from, to, value);
    }
}
