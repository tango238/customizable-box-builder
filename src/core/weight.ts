// 重さの目安。中まで詰まった体積に密度を掛ける。実際の印刷は内部の充填率の分だけ軽い。
import { DENSITY, type Material } from "./params";

/** volume は mm³。 */
export function estimateGrams(volume: number, material: Material): number {
  return (volume / 1000) * DENSITY[material];
}
