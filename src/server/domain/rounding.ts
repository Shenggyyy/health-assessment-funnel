// 算法里的比例都表示为整数之比。先求余数，避免先生成有误差的小数再取整。
function divide(numerator: number, denominator: number) {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new RangeError(
      "Expected a safe integer numerator and a positive safe integer denominator",
    );
  }
  const remainder = numerator % denominator;
  return { whole: (numerator - remainder) / denominator, remainder };
}

/** 四舍五入到整数，恰好一半时远离 0。 */
export function roundRatio(numerator: number, denominator: number): number {
  const { whole, remainder } = divide(numerator, denominator);
  return Math.abs(remainder) * 2 >= denominator ? whole + Math.sign(remainder) : whole;
}

export function ceilRatio(numerator: number, denominator: number): number {
  const { whole, remainder } = divide(numerator, denominator);
  return remainder > 0 ? whole + 1 : whole;
}
