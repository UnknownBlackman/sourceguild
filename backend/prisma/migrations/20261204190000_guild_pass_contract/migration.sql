-- DropIndex
DROP INDEX "guild_passes_chainId_tokenId_key";

-- AlterTable
ALTER TABLE "guild_passes" ADD COLUMN     "contract" TEXT NOT NULL,
ADD COLUMN     "mintTx" TEXT,
ADD COLUMN     "onchainLevel" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "guild_passes_chainId_contract_tokenId_key" ON "guild_passes"("chainId", "contract", "tokenId");

