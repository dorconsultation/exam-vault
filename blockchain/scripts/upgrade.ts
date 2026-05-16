import { ethers, upgrades } from 'hardhat';

async function main() {
  console.log('Upgrading ExamVault to V2...');

  const PROXY_ADDRESS = process.env.CONTRACT_ADDRESS;
  if (!PROXY_ADDRESS) {
    throw new Error('CONTRACT_ADDRESS not set in environment');
  }

  const ExamVaultV2 = await ethers.getContractFactory('ExamVaultV2');

  console.log(`Upgrading proxy at: ${PROXY_ADDRESS}`);

  // Upgrade the proxy to the new implementation
  const upgraded = await upgrades.upgradeProxy(PROXY_ADDRESS, ExamVaultV2);

  await upgraded.waitForDeployment();

  const newImplementationAddress = await upgrades.erc1967.getImplementationAddress(PROXY_ADDRESS);
  console.log(`Upgraded to new implementation: ${newImplementationAddress}`);

  // Verify new implementation
  if (process.env.VERIFY === 'true') {
    console.log('Verifying new implementation...');
    await hre.run('verify:verify', {
      address: newImplementationAddress,
      constructorArguments: [],
    });
  }

  console.log('\nUpgrade complete!');
  console.log('Proxy address remains:', PROXY_ADDRESS);
  console.log('New implementation:', newImplementationAddress);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
