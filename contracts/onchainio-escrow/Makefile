.PHONY deploy-test deploy-main

deploy-test:; source .env && forge script script/DeployEscrow.s.sol --rpc-url sepolia --private-key $PRIVATE_KEY --broadcast
deploy-main:; source .env && forge script script/DeployEscrow.s.sol --rpc-url mainnet --private-key $PRIVATE_KEY --broadcast --verify -vvvv