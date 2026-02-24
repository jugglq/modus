export type PolicyInput = {
  budget: number;
};

export type PolicyConfig = {
  budgetLimit: number;
};

export type PolicyEvaluation = {
  pass: boolean;
  violations: string[];
};

export const evaluatePolicy = (input: PolicyInput, config: PolicyConfig): PolicyEvaluation => {
  const violations: string[] = [];

  if (input.budget > config.budgetLimit) {
    violations.push("budget_exceeded");
  }

  return {
    pass: violations.length === 0,
    violations
  };
};
