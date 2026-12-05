// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/token/ERC721/ERC721.sol";
import {IERC721} from "@openzeppelin/token/ERC721/IERC721.sol";
import {IERC165} from "@openzeppelin/utils/introspection/IERC165.sol";
import {AccessControl} from "@openzeppelin/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/utils/cryptography/ECDSA.sol";
import {IERC4906} from "@openzeppelin/interfaces/IERC4906.sol";
import {Base64} from "@openzeppelin/utils/Base64.sol";
import {Strings} from "@openzeppelin/utils/Strings.sol";

/// ERC-5192: minimal soulbound NFTs.
interface IERC5192 {
    event Locked(uint256 tokenId);
    event Unlocked(uint256 tokenId);

    function locked(uint256 tokenId) external view returns (bool);
}

/**
 * @title SourceGuild Guild Pass
 * @notice A soulbound NFT showing a contributor's verified open-source record: tier, level and XP.
 *
 * - Minting is optional and once per wallet and per GitHub account. The contributor pays gas and
 *   presents a voucher signed by SourceGuild's issuer key, which vouches for their XP at that moment.
 * - The platform keeps passes current with batched `syncBatch` calls from its syncer wallet.
 * - Passes can't be transferred or approved. The holder can burn theirs; the admin can revoke one.
 * - Artwork is an SVG generated on-chain from the stored state, so it needs no server.
 *
 * "Guild Pass" and the tier labels are placeholders; labels are editable by the admin.
 */
contract GuildPass is ERC721, AccessControl, EIP712, IERC4906, IERC5192 {
    using Strings for uint256;

    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");
    bytes32 public constant SYNCER_ROLE = keccak256("SYNCER_ROLE");

    bytes32 private constant MINT_TYPEHASH = keccak256(
        "MintVoucher(address to,uint256 githubId,string login,uint32 xp,uint8 level,uint8 tier,uint256 deadline)"
    );

    struct MintVoucher {
        address to;
        uint256 githubId;
        string login;
        uint32 xp;
        uint8 level;
        uint8 tier;
        uint256 deadline;
    }

    struct Pass {
        uint256 githubId;
        uint32 xp;
        uint8 level; // 1..10
        uint8 tier; // 1..5
        uint64 updatedAt;
        string login;
    }

    uint8 public constant MAX_TIER = 5;
    uint8 public constant MAX_LEVEL = 10;

    mapping(uint256 tokenId => Pass) private _passes;
    mapping(uint256 githubId => uint256 tokenId) public passOfGithub;
    uint256 public totalMinted;
    uint256 public totalSupply;

    string[MAX_TIER + 1] public tierLabels; // index 1..5
    string public profileBaseUrl;

    event PassMinted(uint256 indexed tokenId, address indexed owner, uint256 indexed githubId, uint32 xp, uint8 level, uint8 tier);
    event PassSynced(uint256 indexed tokenId, uint32 xp, uint8 level, uint8 tier);
    event PassBurned(uint256 indexed tokenId, uint256 indexed githubId);

    error Soulbound();
    error VoucherExpired();
    error InvalidSigner();
    error WrongRecipient();
    error AlreadyHasPass();
    error GithubAlreadyMinted(uint256 githubId);
    error InvalidLogin();
    error InvalidTier(uint8 tier);
    error InvalidLevel(uint8 level);
    error InvalidLabel();
    error LengthMismatch();
    error NotOwner();

    constructor(address admin, address issuer, address syncer, string memory baseUrl)
        ERC721("SourceGuild Guild Pass", "GUILD")
        EIP712("SourceGuild Guild Pass", "1")
    {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        if (issuer != address(0)) _grantRole(ISSUER_ROLE, issuer);
        if (syncer != address(0)) _grantRole(SYNCER_ROLE, syncer);
        profileBaseUrl = baseUrl;
        tierLabels = ["", "Tier I", "Tier II", "Tier III", "Tier IV", "Tier V"];
    }

    // ───────────────────────── minting ─────────────────────────

    /// @notice Mint your pass with a voucher from SourceGuild. Caller must be the voucher's `to`.
    function mint(MintVoucher calldata v, bytes calldata signature) external returns (uint256 tokenId) {
        if (block.timestamp > v.deadline) revert VoucherExpired();
        if (v.to != msg.sender) revert WrongRecipient();
        if (balanceOf(v.to) != 0) revert AlreadyHasPass();
        if (passOfGithub[v.githubId] != 0) revert GithubAlreadyMinted(v.githubId);
        _checkLogin(v.login);
        _checkLevelTier(v.level, v.tier);

        address signer = ECDSA.recover(_hashTypedDataV4(hashVoucher(v)), signature);
        if (!hasRole(ISSUER_ROLE, signer)) revert InvalidSigner();

        tokenId = ++totalMinted;
        totalSupply++;
        _passes[tokenId] = Pass(v.githubId, v.xp, v.level, v.tier, uint64(block.timestamp), v.login);
        passOfGithub[v.githubId] = tokenId;
        _safeMint(v.to, tokenId);

        emit Locked(tokenId);
        emit PassMinted(tokenId, v.to, v.githubId, v.xp, v.level, v.tier);
    }

    function hashVoucher(MintVoucher calldata v) public pure returns (bytes32) {
        return keccak256(
            abi.encode(MINT_TYPEHASH, v.to, v.githubId, keccak256(bytes(v.login)), v.xp, v.level, v.tier, v.deadline)
        );
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ───────────────────────── syncing ─────────────────────────

    /// @notice Updates passes to their current XP, level and tier. Burned tokens are skipped.
    function syncBatch(uint256[] calldata tokenIds, uint32[] calldata xps, uint8[] calldata levels, uint8[] calldata tiers)
        external
        onlyRole(SYNCER_ROLE)
    {
        uint256 n = tokenIds.length;
        if (xps.length != n || levels.length != n || tiers.length != n) revert LengthMismatch();
        for (uint256 i; i < n; ++i) {
            uint256 id = tokenIds[i];
            if (_ownerOf(id) == address(0)) continue;
            _checkLevelTier(levels[i], tiers[i]);
            Pass storage p = _passes[id];
            p.xp = xps[i];
            p.level = levels[i];
            p.tier = tiers[i];
            p.updatedAt = uint64(block.timestamp);
            emit PassSynced(id, xps[i], levels[i], tiers[i]);
            emit MetadataUpdate(id);
        }
    }

    // ───────────────────────── burning ─────────────────────────

    /// @notice Destroy your own pass. You can mint again later with a new voucher.
    function burn(uint256 tokenId) external {
        if (ownerOf(tokenId) != msg.sender) revert NotOwner();
        _burnPass(tokenId);
    }

    /// @notice Admin removal, e.g. for fraud.
    function revoke(uint256 tokenId) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _requireOwned(tokenId);
        _burnPass(tokenId);
    }

    function _burnPass(uint256 tokenId) private {
        uint256 githubId = _passes[tokenId].githubId;
        delete passOfGithub[githubId];
        delete _passes[tokenId];
        totalSupply--;
        _burn(tokenId);
        emit PassBurned(tokenId, githubId);
    }

    // ───────────────────────── soulbound ─────────────────────────

    function locked(uint256 tokenId) external view returns (bool) {
        _requireOwned(tokenId);
        return true;
    }

    /// Only mints (from = 0) and burns (to = 0) move tokens.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) revert Soulbound();
        return super._update(to, tokenId, auth);
    }

    function approve(address, uint256) public pure override(ERC721, IERC721) {
        revert Soulbound();
    }

    function setApprovalForAll(address, bool) public pure override(ERC721, IERC721) {
        revert Soulbound();
    }

    // ───────────────────────── admin ─────────────────────────

    function setTierLabel(uint8 tier, string calldata label) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (tier == 0 || tier > MAX_TIER) revert InvalidTier(tier);
        bytes memory b = bytes(label);
        if (b.length == 0 || b.length > 24) revert InvalidLabel();
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c == '"' || c == "<" || c == ">" || c == "&" || c == "\\" || uint8(c) < 0x20) revert InvalidLabel();
        }
        tierLabels[tier] = label;
        if (totalMinted > 0) emit BatchMetadataUpdate(1, totalMinted);
    }

    function setProfileBaseUrl(string calldata url) external onlyRole(DEFAULT_ADMIN_ROLE) {
        profileBaseUrl = url;
        if (totalMinted > 0) emit BatchMetadataUpdate(1, totalMinted);
    }

    // ───────────────────────── reads & metadata ─────────────────────────

    function passOf(uint256 tokenId) external view returns (Pass memory) {
        _requireOwned(tokenId);
        return _passes[tokenId];
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        Pass memory p = _passes[tokenId];
        string memory label = tierLabels[p.tier];
        string memory head = string.concat(
            '{"name":"Guild Pass #', tokenId.toString(), " - @", p.login,
            '","description":"Soulbound proof of verified open-source contributions in web3, issued by SourceGuild.",'
        );
        string memory links = string.concat(
            '"external_url":"', profileBaseUrl, p.login,
            '","image":"data:image/svg+xml;base64,', Base64.encode(bytes(_svg(p, label))), '",'
        );
        string memory json = string.concat(head, links, _attributes(p, label));
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function _attributes(Pass memory p, string memory label) private pure returns (string memory) {
        string memory a = string.concat(
            '"attributes":[{"trait_type":"Tier","value":"', label,
            '"},{"trait_type":"Level","display_type":"number","value":', uint256(p.level).toString()
        );
        string memory b = string.concat(
            '},{"trait_type":"XP","display_type":"number","value":', uint256(p.xp).toString(),
            '},{"trait_type":"GitHub","value":"', p.login, '"}]}'
        );
        return string.concat(a, b);
    }

    /// Tier colours, low to high: clay, steel, verdigris, brass, parchment.
    function _tone(uint8 tier) private pure returns (string memory) {
        if (tier == 5) return "#f2ecdf";
        if (tier == 4) return "#e2b04a";
        if (tier == 3) return "#5fb49c";
        if (tier == 2) return "#7ba7c9";
        return "#b4785a";
    }

    function _svg(Pass memory p, string memory label) private pure returns (string memory) {
        string memory tone = _tone(p.tier);
        string memory frame = string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">',
            '<defs><radialGradient id="g" cx="80%" cy="10%" r="90%"><stop offset="0" stop-color="', tone,
            '" stop-opacity=".35"/><stop offset="1" stop-color="#0d0c0a" stop-opacity="0"/></radialGradient></defs>',
            '<rect width="400" height="400" fill="#0d0c0a"/><rect width="400" height="400" fill="url(#g)"/>',
            '<rect x="14" y="14" width="372" height="372" rx="22" fill="none" stroke="', tone,
            '" stroke-opacity=".55" stroke-width="2"/>'
        );
        string memory header = string.concat(
            '<g font-family="ui-monospace,Menlo,monospace" fill="#a29a8a" font-size="12" letter-spacing="3">',
            '<text x="40" y="58">SOURCEGUILD</text><text x="360" y="58" text-anchor="end">GUILD PASS</text></g>'
        );
        string memory rank = string.concat(
            '<g text-anchor="middle"><text x="200" y="180" font-family="Georgia,serif" font-size="46" fill="', tone, '">',
            label, "</text>"
        );
        string memory stats = string.concat(
            '<text x="200" y="222" font-family="ui-monospace,Menlo,monospace" font-size="15" fill="#d6cebe">LEVEL ',
            uint256(p.level).toString(), " / ", _commas(p.xp), " XP</text></g>"
        );
        string memory footer = string.concat(
            '<line x1="40" y1="300" x2="360" y2="300" stroke="#f2ecdf" stroke-opacity=".12"/>',
            '<text x="40" y="336" font-family="ui-sans-serif,Helvetica,Arial,sans-serif" font-size="20" fill="#f2ecdf">@',
            p.login,
            '</text><text x="40" y="358" font-family="ui-monospace,Menlo,monospace" font-size="10" letter-spacing="2" fill="#8a8274">SOULBOUND - VERIFIED OPEN-SOURCE WORK</text></svg>'
        );
        return string.concat(frame, header, rank, stats, footer);
    }

    /// 1240 → "1,240"
    function _commas(uint256 n) private pure returns (string memory) {
        string memory s = n.toString();
        bytes memory b = bytes(s);
        if (b.length <= 3) return s;
        bytes memory out = new bytes(b.length + (b.length - 1) / 3);
        uint256 j = out.length;
        for (uint256 i = b.length; i > 0; --i) {
            out[--j] = b[i - 1];
            if (i > 1 && (b.length - i + 1) % 3 == 0) out[--j] = ",";
        }
        return string(out);
    }

    function _checkLogin(string calldata login) private pure {
        bytes memory b = bytes(login);
        if (b.length == 0 || b.length > 39) revert InvalidLogin();
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            bool ok = (c >= "0" && c <= "9") || (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c == "-";
            if (!ok) revert InvalidLogin();
        }
    }

    function _checkLevelTier(uint8 level, uint8 tier) private pure {
        if (tier == 0 || tier > MAX_TIER) revert InvalidTier(tier);
        if (level == 0 || level > MAX_LEVEL) revert InvalidLevel(level);
    }

    function supportsInterface(bytes4 interfaceId) public view override(ERC721, AccessControl, IERC165) returns (bool) {
        return interfaceId == type(IERC5192).interfaceId || interfaceId == bytes4(0x49064906)
            || super.supportsInterface(interfaceId);
    }
}
