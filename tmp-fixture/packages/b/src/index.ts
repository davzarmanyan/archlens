export const fromB = (): string => {
  const load = async (): Promise<typeof import('@fx/c')> => import('@fx/c');
  void load;
  return 'b';
};
