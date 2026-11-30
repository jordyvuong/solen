// The S3_TEST_* and WEBDAV_TEST_* variables of the developer's .env (CI sets them directly).
try {
  process.loadEnvFile(new URL('../../../.env', import.meta.url))
} catch {
  // No .env file.
}
