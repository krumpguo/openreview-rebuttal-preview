export const SAMPLE = String.raw`### Response to Reviewer 1

Thank you for the constructive feedback. We clarify the evaluation setup and add results for the missing ablation below.

**R1 · Additional ablation.** We ran both variants with the same data split and training budget.

| Variant | Accuracy ↑ | Runs |
| :--- | ---: | ---: |
| Baseline | 81.2% | 3 |
| Proposed | **84.6%** | 3 |

**R2 · Notation.** We use $x_i$ for the $i$-th input. The objective is averaged over all examples:

$$
L = \\frac{1}{n} \\sum_{i=1}^n \\ell(x_i).
$$

> We will add the complete settings and results to the revised paper.
`
