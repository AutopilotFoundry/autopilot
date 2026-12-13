// Подозрительно дорогая итерация: дороже медианы недавних в заданное число раз.
// Нужна история хотя бы из нескольких итераций, а копеечные итерации не тревожат
const MIN_HISTORY = 5;
const MIN_COST_USD = 0.05;

export class CostAnomalyPolicy {
  public isExpensive(cost: number, recentCosts: number[], factor: number): boolean {
    if (factor <= 0 || cost < MIN_COST_USD) return false;
    const costs = recentCosts.filter(value => value > 0).sort((a, b) => a - b);
    if (costs.length < MIN_HISTORY) return false;
    const middle = Math.floor(costs.length / 2);
    const median =
      costs.length % 2 === 0
        ? ((costs[middle - 1] ?? 0) + (costs[middle] ?? 0)) / 2
        : (costs[middle] ?? 0);
    return median > 0 && cost > median * factor;
  }
}
