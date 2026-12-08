export function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const err = error as { code?: unknown; cause?: unknown };
  if (err.code === '23505') {
    return true;
  }

  if (err.cause && typeof err.cause === 'object') {
    return (err.cause as { code?: unknown }).code === '23505';
  }

  return false;
}
