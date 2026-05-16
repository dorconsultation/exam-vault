import { ethers } from 'hardhat';

async function main() {
  console.log('Deploying ExamVault contract...');

  const ExamVault = await ethers.getContractFactory('ExamVault');
  const examVault = await ExamVault.deploy();

  await examVault.waitForDeployment();

  const address = await examVault.getAddress();
  console.log(`ExamVault deployed to: ${address}`);

  // Verify contract on Polygonscan (if on testnet/mainnet)
  if (process.env.VERIFY === 'true') {
    console.log('Waiting for confirmations...');
    await examVault.deploymentTransaction()?.wait(5);

    console.log('Verifying contract...');
    await hre.run('verify:verify', {
      address: address,
      constructorArguments: [],
    });
  }

  console.log('\nDeployment complete!');
  console.log('Update your .env with:');
  console.log(`CONTRACT_ADDRESS=${address}`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
