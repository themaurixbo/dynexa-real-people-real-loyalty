// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {ERC20Capped} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Capped.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {DXAToken} from "../src/DXAToken.sol";

contract DXATokenTest is Test {
    DXAToken dxa;
    address admin = makeAddr("admin");
    address minter = makeAddr("minter");
    address guardian = makeAddr("guardian");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    uint256 constant CAP = 1_000_000e18;

    function setUp() public {
        dxa = new DXAToken(CAP, 1 days, admin, minter, guardian);
    }

    function _issue(address to, uint256 amount, bytes32 ref) internal {
        vm.prank(minter);
        dxa.issue(to, amount, ref);
    }

    function test_metadata() public view {
        assertEq(dxa.name(), "Dynexas");
        assertEq(dxa.symbol(), "DXA");
        assertEq(dxa.decimals(), 18);
        assertEq(dxa.cap(), CAP);
        assertEq(dxa.totalSupply(), 0);
    }

    function test_issue_valid() public {
        _issue(alice, 100e18, "inv-1");
        assertEq(dxa.balanceOf(alice), 100e18);
        assertEq(dxa.totalIssued(), 100e18);
    }

    function test_issue_unauthorized() public {
        bytes32 role = dxa.MINTER_ROLE();
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, admin, role
            )
        );
        vm.prank(admin);
        dxa.issue(admin, 1, "x");
    }

    function test_issue_rejectsReusedReference() public {
        _issue(alice, 1e18, "inv-1");
        vm.expectRevert(abi.encodeWithSelector(DXAToken.ReferenceUsed.selector, bytes32("inv-1")));
        _issue(alice, 1e18, "inv-1");
    }

    function test_issue_requiresReference() public {
        vm.expectRevert(DXAToken.MissingReference.selector);
        _issue(alice, 1, bytes32(0));
    }

    function test_issue_cannotExceedCap() public {
        _issue(alice, CAP, "all");
        vm.expectRevert(abi.encodeWithSelector(ERC20Capped.ERC20ExceededCap.selector, CAP + 1, CAP));
        _issue(alice, 1, "more");
    }

    function test_transfer() public {
        _issue(alice, 10e18, "inv-1");
        vm.prank(alice);
        dxa.transfer(bob, 4e18);
        assertEq(dxa.balanceOf(bob), 4e18);
    }

    function test_burn_onlyOwnBalance() public {
        _issue(alice, 10e18, "inv-1");
        vm.prank(alice);
        dxa.burn(3e18);
        assertEq(dxa.totalSupply(), 7e18);
        assertEq(dxa.totalBurned(), 3e18);

        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, admin, 0, 1)
        );
        vm.prank(admin);
        dxa.burnFrom(alice, 1);
    }

    function test_pause_stopsIssuanceNotTransfers() public {
        _issue(alice, 10e18, "inv-1");
        vm.prank(guardian);
        dxa.setIssuancePaused(true);

        vm.expectRevert(DXAToken.IssuanceIsPaused.selector);
        _issue(alice, 1, "inv-2");

        vm.prank(alice);
        dxa.transfer(bob, 1e18);
        assertEq(dxa.balanceOf(bob), 1e18);
    }

    function test_pause_onlyGuardian() public {
        vm.expectRevert();
        vm.prank(minter);
        dxa.setIssuancePaused(true);
    }

    function test_adminHandover_isDelayed() public {
        vm.prank(admin);
        dxa.beginDefaultAdminTransfer(bob);
        vm.expectRevert();
        vm.prank(bob);
        dxa.acceptDefaultAdminTransfer();

        vm.warp(block.timestamp + 1 days + 1);
        vm.prank(bob);
        dxa.acceptDefaultAdminTransfer();
        assertEq(dxa.defaultAdmin(), bob);
    }

    function test_adminCannotAlsoBeIssuer() public {
        vm.expectRevert(DXAToken.AdminCannotIssue.selector);
        new DXAToken(CAP, 1 days, admin, admin, guardian);
    }
}
