// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Base64} from "@openzeppelin/utils/Base64.sol";
import {IAccessControl} from "@openzeppelin/access/IAccessControl.sol";
import {GuildPass, IERC5192} from "../src/GuildPass.sol";

contract GuildPassTest is Test {
    GuildPass pass;
    address admin = makeAddr("admin");
    uint256 issuerKey = 0xA11CE;
    address issuer;
    address syncer = makeAddr("syncer");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    function setUp() public {
        issuer = vm.addr(issuerKey);
        pass = new GuildPass(admin, issuer, syncer, "https://sourceguild.xyz/u/");
    }

    function _voucher(address to, uint256 githubId, string memory login) internal view returns (GuildPass.MintVoucher memory) {
        return GuildPass.MintVoucher(to, githubId, login, 1240, 5, 2, block.timestamp + 1 hours);
    }

    function _sign(GuildPass.MintVoucher memory v, uint256 key) internal view returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", pass.domainSeparator(), pass.hashVoucher(v)));
        (uint8 r, bytes32 s1, bytes32 s2) = vm.sign(key, digest);
        return abi.encodePacked(s1, s2, r);
    }

    function _mintAlice() internal returns (uint256) {
        GuildPass.MintVoucher memory v = _voucher(alice, 11, "alice");
        bytes memory sig = _sign(v, issuerKey);
        vm.prank(alice);
        return pass.mint(v, sig);
    }

    // ───────────── minting ─────────────

    function test_MintWithVoucher() public {
        GuildPass.MintVoucher memory v = _voucher(alice, 11, "alice");
        bytes memory sig = _sign(v, issuerKey);

        vm.expectEmit(false, false, false, true);
        emit IERC5192.Locked(1);
        vm.expectEmit(true, true, true, true);
        emit GuildPass.PassMinted(1, alice, 11, 1240, 5, 2);
        vm.prank(alice);
        uint256 id = pass.mint(v, sig);

        assertEq(id, 1);
        assertEq(pass.ownerOf(1), alice);
        assertEq(pass.passOfGithub(11), 1);
        assertEq(pass.totalSupply(), 1);
        assertTrue(pass.locked(1));
        GuildPass.Pass memory p = pass.passOf(1);
        assertEq(p.xp, 1240);
        assertEq(p.level, 5);
        assertEq(p.tier, 2);
        assertEq(p.login, "alice");
    }

    function test_RejectsWrongSigner() public {
        GuildPass.MintVoucher memory v = _voucher(alice, 11, "alice");
        bytes memory sig = _sign(v, 0xBAD);
        vm.expectRevert(GuildPass.InvalidSigner.selector);
        vm.prank(alice);
        pass.mint(v, sig);
    }

    function test_RejectsTamperedVoucher() public {
        GuildPass.MintVoucher memory v = _voucher(alice, 11, "alice");
        bytes memory sig = _sign(v, issuerKey);
        v.xp = 999_999; // inflate after signing
        vm.expectRevert(GuildPass.InvalidSigner.selector);
        vm.prank(alice);
        pass.mint(v, sig);
    }

    function test_RejectsExpiredVoucher() public {
        GuildPass.MintVoucher memory v = _voucher(alice, 11, "alice");
        bytes memory sig = _sign(v, issuerKey);
        vm.warp(v.deadline + 1);
        vm.expectRevert(GuildPass.VoucherExpired.selector);
        vm.prank(alice);
        pass.mint(v, sig);
    }

    function test_OnlyVoucherRecipientMints() public {
        GuildPass.MintVoucher memory v = _voucher(alice, 11, "alice");
        bytes memory sig = _sign(v, issuerKey);
        vm.expectRevert(GuildPass.WrongRecipient.selector);
        vm.prank(bob);
        pass.mint(v, sig);
    }

    function test_OnePerWalletAndPerGithub() public {
        _mintAlice();

        // Same wallet, another GitHub account.
        GuildPass.MintVoucher memory v2 = _voucher(alice, 12, "alice2");
        bytes memory sig2 = _sign(v2, issuerKey);
        vm.expectRevert(GuildPass.AlreadyHasPass.selector);
        vm.prank(alice);
        pass.mint(v2, sig2);

        // Same GitHub account, another wallet.
        GuildPass.MintVoucher memory v3 = _voucher(bob, 11, "alice");
        bytes memory sig3 = _sign(v3, issuerKey);
        vm.expectRevert(abi.encodeWithSelector(GuildPass.GithubAlreadyMinted.selector, 11));
        vm.prank(bob);
        pass.mint(v3, sig3);
    }

    function test_RejectsBadLoginTierLevel() public {
        GuildPass.MintVoucher memory v = _voucher(alice, 11, 'al"ice');
        bytes memory sig = _sign(v, issuerKey);
        vm.expectRevert(GuildPass.InvalidLogin.selector);
        vm.prank(alice);
        pass.mint(v, sig);

        v = _voucher(alice, 11, "alice");
        v.tier = 6;
        sig = _sign(v, issuerKey);
        vm.expectRevert(abi.encodeWithSelector(GuildPass.InvalidTier.selector, 6));
        vm.prank(alice);
        pass.mint(v, sig);

        v = _voucher(alice, 11, "alice");
        v.level = 0;
        sig = _sign(v, issuerKey);
        vm.expectRevert(abi.encodeWithSelector(GuildPass.InvalidLevel.selector, 0));
        vm.prank(alice);
        pass.mint(v, sig);
    }

    // ───────────── soulbound ─────────────

    function test_CannotTransferOrApprove() public {
        _mintAlice();
        vm.startPrank(alice);
        vm.expectRevert(GuildPass.Soulbound.selector);
        pass.transferFrom(alice, bob, 1);
        vm.expectRevert(GuildPass.Soulbound.selector);
        pass.safeTransferFrom(alice, bob, 1);
        vm.expectRevert(GuildPass.Soulbound.selector);
        pass.approve(bob, 1);
        vm.expectRevert(GuildPass.Soulbound.selector);
        pass.setApprovalForAll(bob, true);
        vm.stopPrank();
    }

    function test_HolderBurnsAndCanRemint() public {
        _mintAlice();
        vm.expectRevert(GuildPass.NotOwner.selector);
        vm.prank(bob);
        pass.burn(1);

        vm.prank(alice);
        pass.burn(1);
        assertEq(pass.balanceOf(alice), 0);
        assertEq(pass.passOfGithub(11), 0);
        assertEq(pass.totalSupply(), 0);

        uint256 id = _mintAlice();
        assertEq(id, 2);
    }

    function test_AdminRevokes() public {
        _mintAlice();
        vm.expectRevert();
        vm.prank(bob);
        pass.revoke(1);
        vm.prank(admin);
        pass.revoke(1);
        vm.expectRevert();
        pass.ownerOf(1);
    }

    // ───────────── syncing ─────────────

    function test_SyncerUpdatesPasses() public {
        _mintAlice();
        uint256[] memory ids = new uint256[](2);
        ids[0] = 1;
        ids[1] = 99; // never minted: skipped
        uint32[] memory xps = new uint32[](2);
        xps[0] = 6100;
        uint8[] memory levels = new uint8[](2);
        levels[0] = 9;
        levels[1] = 1;
        uint8[] memory tiers = new uint8[](2);
        tiers[0] = 4;
        tiers[1] = 1;

        vm.expectEmit(true, false, false, true);
        emit GuildPass.PassSynced(1, 6100, 9, 4);
        vm.prank(syncer);
        pass.syncBatch(ids, xps, levels, tiers);

        GuildPass.Pass memory p = pass.passOf(1);
        assertEq(p.xp, 6100);
        assertEq(p.level, 9);
        assertEq(p.tier, 4);
    }

    function test_OnlySyncerSyncs() public {
        _mintAlice();
        uint256[] memory ids = new uint256[](1);
        ids[0] = 1;
        uint32[] memory xps = new uint32[](1);
        uint8[] memory lv = new uint8[](1);
        lv[0] = 1;
        uint8[] memory t = new uint8[](1);
        t[0] = 1;
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, alice, pass.SYNCER_ROLE())
        );
        vm.prank(alice);
        pass.syncBatch(ids, xps, lv, t);

        uint8[] memory short = new uint8[](0);
        vm.expectRevert(GuildPass.LengthMismatch.selector);
        vm.prank(syncer);
        pass.syncBatch(ids, xps, lv, short);
    }

    // ───────────── metadata ─────────────

    function test_TokenUriIsOnChainJsonWithSvg() public {
        _mintAlice();
        string memory uri = pass.tokenURI(1);
        assertEq(_prefix(uri, 29), "data:application/json;base64,");
        string memory json = string(Base64.decode(_slice(uri, 29)));
        assertTrue(_contains(json, '"name":"Guild Pass #1 - @alice"'));
        assertTrue(_contains(json, '"external_url":"https://sourceguild.xyz/u/alice"'));
        assertTrue(_contains(json, '"trait_type":"Tier","value":"Tier II"'));
        assertTrue(_contains(json, '"trait_type":"XP","display_type":"number","value":1240'));
        assertTrue(_contains(json, "data:image/svg+xml;base64,"));
    }

    function test_SvgShowsFormattedXp() public {
        _mintAlice();
        string memory json = string(Base64.decode(_slice(pass.tokenURI(1), 29)));
        uint256 at = _indexOf(json, "data:image/svg+xml;base64,") + 26;
        uint256 end = _indexOf(json, '","attributes"');
        string memory svg = string(Base64.decode(_range(json, at, end)));
        assertTrue(_contains(svg, "LEVEL 5 / 1,240 XP"));
        assertTrue(_contains(svg, "@alice"));
    }

    function test_AdminRenamesTiers() public {
        _mintAlice();
        vm.prank(admin);
        pass.setTierLabel(2, "Journeyman");
        string memory json = string(Base64.decode(_slice(pass.tokenURI(1), 29)));
        assertTrue(_contains(json, '"value":"Journeyman"'));

        vm.startPrank(admin);
        vm.expectRevert(GuildPass.InvalidLabel.selector);
        pass.setTierLabel(2, "<script>");
        vm.expectRevert(abi.encodeWithSelector(GuildPass.InvalidTier.selector, 0));
        pass.setTierLabel(0, "x");
        vm.stopPrank();
    }

    function test_SupportsInterfaces() public view {
        assertTrue(pass.supportsInterface(0x80ac58cd)); // ERC-721
        assertTrue(pass.supportsInterface(0xb45a3c0e)); // ERC-5192
        assertTrue(pass.supportsInterface(0x49064906)); // ERC-4906
    }

    // ───────────── string helpers ─────────────

    function _prefix(string memory s, uint256 n) internal pure returns (string memory) {
        return _range(s, 0, n);
    }

    function _slice(string memory s, uint256 from) internal pure returns (string memory) {
        return _range(s, from, bytes(s).length);
    }

    function _range(string memory s, uint256 from, uint256 to) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        bytes memory out = new bytes(to - from);
        for (uint256 i = from; i < to; ++i) out[i - from] = b[i];
        return string(out);
    }

    function _indexOf(string memory s, string memory needle) internal pure returns (uint256) {
        bytes memory h = bytes(s);
        bytes memory n = bytes(needle);
        for (uint256 i; i + n.length <= h.length; ++i) {
            bool hit = true;
            for (uint256 j; j < n.length; ++j) {
                if (h[i + j] != n[j]) {
                    hit = false;
                    break;
                }
            }
            if (hit) return i;
        }
        return type(uint256).max;
    }

    function _contains(string memory s, string memory needle) internal pure returns (bool) {
        return _indexOf(s, needle) != type(uint256).max;
    }
}
