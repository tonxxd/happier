// Vitest/node stub for `react-native-worklets`. Its published ESM uses extensionless imports that
// node cannot resolve, and there is only one JS thread here: scheduling runs the function in place.

type AnyFunction = (...args: any[]) => unknown;

export const scheduleOnRN = <TFunction extends AnyFunction>(fn: TFunction, ...args: Parameters<TFunction>): void => {
    fn(...args);
};

export const scheduleOnUI = scheduleOnRN;
