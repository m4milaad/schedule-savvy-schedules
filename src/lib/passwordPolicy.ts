// Keep the original provider's rules for legacy builds.
export const newPasswordMinimum = (legacy: number) =>
  import.meta.env.VITE_ACADEX_BACKEND === 'v1' ? 15 : legacy;
