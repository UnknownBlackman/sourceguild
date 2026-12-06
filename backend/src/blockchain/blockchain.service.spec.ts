import { BlockchainService } from './blockchain.service';

describe('BlockchainService id derivation', () => {
  const uuid = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

  it('left-pads the UUID into a bytes32 ref', () => {
    expect(BlockchainService.bountyRef(uuid)).toBe(
      '0x000000000000000000000000000000003f2504e04f8941d39a0c0305e82c3301',
    );
  });

  it('rejects malformed ids', () => {
    expect(() => BlockchainService.bountyRef('not-a-uuid')).toThrow();
  });

  it('matches BountyEscrow.escrowId(company, ref)', () => {
    // Expected value from: cast keccak $(cast abi-encode "f(address,bytes32)" <company> <ref>)
    const company = '0x00000000000000000000000000000000000000c0';
    expect(BlockchainService.escrowId(company, uuid)).toBe(EXPECTED);
  });

  it('converts 6-decimal token amounts', () => {
    expect(BlockchainService.toTokenUnits('1000.5')).toBe(1_000_500_000n);
  });
});

const EXPECTED = '0x0b138dff9580a668527c4184e4f912a2bf16fb1177df34c2b03ffcda4c45875b';
