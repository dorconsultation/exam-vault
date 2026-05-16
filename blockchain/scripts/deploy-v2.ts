import { ethers, upgrades } from 'hardhat';

async function main() {
  console.log('Deploying ExamVaultV2 with UUPS proxy...');

  const ExamVaultV2 = await ethers.getContractFactory('ExamVaultV2');

  // Deploy with UUPS proxy pattern
  const examVault = await upgrades.deployProxy(ExamVaultV2, [], {
    kind: 'uups',
  });

  await examVault.waitForDeployment();

  const proxyAddress = await examVault.getAddress();
  console.log(`ExamVaultV2 proxy deployed to: ${proxyAddress}`);

  // Get the implementation address
  const implementationAddress = await upgrades.erc1967.getImplementationAddress(proxyAddress);
  console.log(`Implementation address: ${implementationAddress}`);

  // Verify contract on Polygonscan (if on testnet/mainnet)
  if (process.env.VERIFY === 'true') {
    console.log('Waiting for confirmations...');
    await examVault.deploymentTransaction()?.wait(5);

    console.log('Verifying implementation contract...');
    await hre.run('verify:verify', {
      address: implementationAddress,
      constructorArguments: [],
    });
  }

  console.log('\nDeployment complete!');
  console.log('Update your .env with:');
  console.log(`CONTRACT_ADDRESS=${proxyAddress}`);
  console.log(`IMPLEMENTATION_ADDRESS=${implementationAddress}`);
  console.log('\nTo upgrade in the future:');
  console.log('npx hardhat run scripts/upgrade.ts --network polygonAmoy');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
