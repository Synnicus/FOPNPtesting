export function submitAreaAttackOnce(
  submission: { current: boolean },
  submit: () => void,
): boolean {
  if (submission.current) return false;
  submission.current = true;
  submit();
  return true;
}
