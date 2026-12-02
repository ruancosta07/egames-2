export function getJwtSecret(): string {
  return process.env.JWT_KEY || 'dev-insecure-jwt-key-change-me';
}

export function isOAuthConfigured(provider: 'google' | 'github'): boolean {
  if (provider === 'google') {
    return Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
    );
  }

  return Boolean(
    process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET,
  );
}
