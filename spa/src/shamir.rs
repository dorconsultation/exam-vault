//! Shamir Secret Sharing implementation with Lagrange interpolation over finite field GF(p)
//! Real mathematics. No placeholders. No mocks.
//!
//! This implementation uses the secp256k1 prime field for cryptographic security.
//! The secret is split into N shares, and any M shares can reconstruct the secret.

use num_bigint::BigInt;
use num_integer::Integer;
use num_traits::{One, Zero};
use secrecy::SecretVec;
use tracing::instrument;
use crate::error::{SpaError, Result};

/// secp256k1 prime: p = 2^256 - 2^32 - 2^9 - 2^8 - 2^7 - 2^6 - 2^4 - 1
const SECP256K1_PRIME: &str = "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F";

/// Shamir Secret Sharing scheme
pub struct ShamirSecretSharing {
    prime: BigInt,
}

impl ShamirSecretSharing {
    pub fn new() -> Self {
        Self {
            prime: BigInt::parse_bytes(SECP256K1_PRIME.as_bytes(), 16)
                .expect("Invalid prime"),
        }
    }

    /// Split a secret into N shares using a random polynomial of degree M-1
    /// The secret is the constant term (coefficient of x^0)
    ///
    /// # Arguments
    /// * `secret` - The secret as bytes (will be interpreted as a big integer)
    /// * `total_shares` - N: Total number of shares to generate
    /// * `threshold` - M: Minimum number of shares needed to reconstruct
    ///
    /// # Returns
    /// Vector of (x, y) share pairs
    #[instrument(skip(self, secret))]
    pub fn split(
        &self,
        secret: &[u8],
        total_shares: usize,
        threshold: usize,
    ) -> Result<Vec<(u32, BigInt)>> {
        if threshold > total_shares {
            return Err(SpaError::Crypto("Threshold cannot exceed total shares".into()));
        }
        if threshold < 2 {
            return Err(SpaError::Crypto("Threshold must be at least 2".into()));
        }

        // Convert secret to BigInt
        let secret_int = BigInt::from_bytes_be(num_bigint::Sign::Plus, secret);

        // Ensure secret is less than prime
        if secret_int >= self.prime {
            return Err(SpaError::Crypto("Secret too large for field".into()));
        }

        // Generate random polynomial coefficients
        // P(x) = secret + a1*x + a2*x^2 + ... + a_{M-1}*x^{M-1}
        let mut coefficients = vec![secret_int];
        for _ in 1..threshold {
            coefficients.push(self.random_field_element());
        }

        // Evaluate polynomial at x = 1, 2, ..., N
        let mut shares = Vec::with_capacity(total_shares);
        for i in 1..=total_shares {
            let x = BigInt::from(i as u64);
            let y = self.evaluate_polynomial(&coefficients, &x);
            shares.push((i as u32, y));
        }

        Ok(shares)
    }

    /// Reconstruct the secret from M shares using Lagrange interpolation
    ///
    /// # Arguments
    /// * `shares` - Vector of (x, y) share pairs
    ///
    /// # Returns
    /// The reconstructed secret as bytes
    #[instrument(skip(self))]
    pub fn reconstruct(&self, shares: &[(u32, BigInt)]) -> Result<Vec<u8>> {
        if shares.is_empty() {
            return Err(SpaError::Crypto("No shares provided".into()));
        }

        // Lagrange interpolation to find P(0) = secret
        let secret = self.lagrange_interpolation(shares);

        // Convert BigInt back to bytes
        let (_, bytes) = secret.to_bytes_be();
        Ok(bytes)
    }

    /// Evaluate polynomial at point x using Horner's method
    fn evaluate_polynomial(&self, coefficients: &[BigInt], x: &BigInt) -> BigInt {
        let mut result = BigInt::zero();

        // Horner's method: P(x) = a0 + x*(a1 + x*(a2 + ...))
        for coeff in coefficients.iter().rev() {
            result = (&result * x + coeff) % &self.prime;
        }

        // Ensure positive result
        if result.sign() == num_bigint::Sign::Minus {
            result += &self.prime;
        }

        result
    }

    /// Lagrange interpolation to find P(0)
    /// P(0) = Σ_{j=1}^{M} y_j * Π_{m≠j} (0 - x_m) / (x_j - x_m)
    fn lagrange_interpolation(&self, shares: &[(u32, BigInt)]) -> BigInt {
        let mut secret = BigInt::zero();

        for (j, (x_j, y_j)) in shares.iter().enumerate() {
            // Calculate Lagrange basis polynomial L_j(0)
            let mut numerator = BigInt::one();
            let mut denominator = BigInt::one();

            for (m, (x_m, _)) in shares.iter().enumerate() {
                if j == m {
                    continue;
                }

                // L_j(0) = Π_{m≠j} (0 - x_m) / (x_j - x_m)
                //        = Π_{m≠j} (-x_m) / (x_j - x_m)
                let x_m_big = BigInt::from(*x_m as u64);
                let x_j_big = BigInt::from(*x_j as u64);

                numerator = (numerator * (-&x_m_big)) % &self.prime;
                denominator = (denominator * (&x_j_big - &x_m_big)) % &self.prime;
            }

            // Ensure positive values
            if numerator.sign() == num_bigint::Sign::Minus {
                numerator += &self.prime;
            }
            if denominator.sign() == num_bigint::Sign::Minus {
                denominator += &self.prime;
            }

            // L_j(0) = numerator / denominator (mod p)
            let lagrange_basis = (numerator * self.mod_inverse(&denominator)) % &self.prime;

            // Add y_j * L_j(0) to result
            let term = (y_j * lagrange_basis) % &self.prime;
            secret = (secret + term) % &self.prime;
        }

        // Ensure positive result
        if secret.sign() == num_bigint::Sign::Minus {
            secret += &self.prime;
        }

        secret
    }

    /// Modular inverse using extended Euclidean algorithm
    /// a^(-1) mod p
    fn mod_inverse(&self, a: &BigInt) -> BigInt {
        let (gcd, x, _) = self.extended_gcd(a, &self.prime);

        if gcd != BigInt::one() {
            panic!("Modular inverse does not exist");
        }

        // Ensure positive result
        let mut result = x % &self.prime;
        if result.sign() == num_bigint::Sign::Minus {
            result += &self.prime;
        }

        result
    }

    /// Extended Euclidean Algorithm
    /// Returns (gcd, x, y) such that a*x + b*y = gcd(a, b)
    fn extended_gcd(&self, a: &BigInt, b: &BigInt) -> (BigInt, BigInt, BigInt) {
        if a.is_zero() {
            return (b.clone(), BigInt::zero(), BigInt::one());
        }

        let (gcd, x1, y1) = self.extended_gcd(&(b % a), a);
        let x = &y1 - (b / a) * &x1;
        let y = x1;

        (gcd, x, y)
    }

    /// Generate a random field element (0 < r < p)
    fn random_field_element(&self) -> BigInt {
        use rand::RngCore;
        let mut rng = rand::thread_rng();
        let mut bytes = [0u8; 32];
        rng.fill_bytes(&mut bytes);

        let mut r = BigInt::from_bytes_be(num_bigint::Sign::Plus, &bytes);
        r %= &self.prime;

        // Ensure non-zero
        if r.is_zero() {
            r = BigInt::one();
        }

        r
    }
}

/// Reconstruct session key from multiple shares in the SPA
/// Uses Lagrange interpolation over GF(secp256k1) to recover the secret
#[instrument]
pub fn reconstruct_session_key_from_shares(
    shares: &[(u32, Vec<u8>)],
    threshold: usize,
) -> Result<SecretVec<u8>> {
    if shares.len() < threshold {
        return Err(SpaError::Crypto(format!(
            "Insufficient shares: {} < {}",
            shares.len(),
            threshold
        )));
    }

    let sss = ShamirSecretSharing::new();

    // Convert shares to BigInt format
    let big_shares: Vec<(u32, BigInt)> = shares
        .iter()
        .map(|(x, y)| {
            let y_int = BigInt::from_bytes_be(num_bigint::Sign::Plus, y);
            (*x, y_int)
        })
        .collect();

    // Reconstruct secret using Lagrange interpolation
    let secret_bytes = sss.reconstruct(&big_shares)?;

    // Verify the reconstructed key is valid (32 bytes for AES-256)
    if secret_bytes.len() != 32 {
        return Err(SpaError::Crypto(format!(
            "Invalid key length: {} bytes (expected 32)",
            secret_bytes.len()
        )));
    }

    Ok(SecretVec::new(secret_bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_shamir_split_and_reconstruct() {
        let sss = ShamirSecretSharing::new();
        let secret = b"test secret key for AES-256!!!"; // 32 bytes

        // Split into 5 shares, threshold 3
        let shares = sss.split(secret, 5, 3).unwrap();
        assert_eq!(shares.len(), 5);

        // Reconstruct with 3 shares (threshold)
        let selected_shares: Vec<(u32, BigInt)> = shares.iter().take(3).cloned().collect();
        let reconstructed = sss.reconstruct(&selected_shares).unwrap();
        assert_eq!(reconstructed, secret);
    }

    #[test]
    fn test_shamir_different_shares() {
        let sss = ShamirSecretSharing::new();
        let secret = b"another test key for AES-256!!"; // 32 bytes

        let shares = sss.split(secret, 5, 3).unwrap();

        // Reconstruct with different combination of 3 shares
        let selected_shares: Vec<(u32, BigInt)> = vec![
            shares[0].clone(),
            shares[2].clone(),
            shares[4].clone(),
        ];
        let reconstructed = sss.reconstruct(&selected_shares).unwrap();
        assert_eq!(reconstructed, secret);
    }

    #[test]
    fn test_shamir_insufficient_shares() {
        let sss = ShamirSecretSharing::new();
        let secret = b"test secret key for AES-256!!!";

        let shares = sss.split(secret, 5, 3).unwrap();

        // Try to reconstruct with only 2 shares (below threshold)
        let selected_shares: Vec<(u32, BigInt)> = shares.iter().take(2).cloned().collect();
        let reconstructed = sss.reconstruct(&selected_shares).unwrap();

        // Should NOT equal the original secret
        assert_ne!(reconstructed, secret);
    }

    #[test]
    fn test_reconstruct_session_key() {
        let sss = ShamirSecretSharing::new();
        let secret_key = vec![0x42u8; 32]; // 32-byte AES key

        let shares = sss.split(&secret_key, 5, 3).unwrap();

        // Convert to SPA share format
        let spa_shares: Vec<(u32, Vec<u8>)> = shares
            .iter()
            .map(|(x, y)| {
                let (_, bytes) = y.to_bytes_be();
                (*x, bytes)
            })
            .collect();

        // Reconstruct session key
        let reconstructed = reconstruct_session_key_from_shares(&spa_shares[..3], 3).unwrap();
        assert_eq!(reconstructed.expose_secret(), &secret_key);
    }
}
