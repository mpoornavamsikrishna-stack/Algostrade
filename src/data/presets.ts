export interface ProblemPreset {
  id: string;
  title: string;
  domain: string;
  problemStatement: string;
  constraintsHint: string;
  optimizationGoal: string;
}

export const PROBLEM_PRESETS: ProblemPreset[] = [
  {
    id: "two-sum-indices",
    title: "Two Sum Pair Indices",
    domain: "Hash Table · Arrays",
    problemStatement:
      "Given an array of integers nums and an integer target, return the two distinct 0-based indices [i, j] (with i < j) such that nums[i] + nums[j] equals target. If no valid pair exists, return an empty array [].",
    constraintsHint: "Array length 0 to 10^5; integers may be negative or zero.",
    optimizationGoal: "Optimal Time",
  },
  {
    id: "merge-intervals",
    title: "Merge Overlapping Intervals",
    domain: "Sorting · Intervals",
    problemStatement:
      "Given a list of closed intervals where each interval is [start, end], merge all overlapping or touching intervals and return a sorted list of non-overlapping intervals covering the exact same ranges.",
    constraintsHint: "Input intervals may be unsorted or empty. Touching endpoints like [1,4] and [4,5] merge into [1,5].",
    optimizationGoal: "Balanced time and space",
  },
  {
    id: "longest-increasing-subseq",
    title: "Longest Strictly Increasing Subsequence",
    domain: "Dynamic Programming · Binary Search",
    problemStatement:
      "Given an integer array nums, compute the length of the longest strictly increasing subsequence. Elements do not need to be contiguous, but must preserve original relative order.",
    constraintsHint: "Handle empty array (return 0), duplicates (strictly increasing means equal values do not extend), and negative integers.",
    optimizationGoal: "Optimal Time",
  },
  {
    id: "valid-brackets",
    title: "Balanced Nested Brackets Validator",
    domain: "Stack · String Parsing",
    problemStatement:
      "Given a string s containing bracket characters '(', ')', '{', '}', '[', ']' as well as arbitrary non-bracket text characters, determine whether all brackets are properly opened and closed in valid nested order. Return true if valid, false otherwise.",
    constraintsHint: "Empty string is valid (true). Non-bracket characters should be ignored safely.",
    optimizationGoal: "Balanced time and space",
  },
  {
    id: "dijkstra-shortest-path",
    title: "Shortest Path in Weighted Directed Graph",
    domain: "Graph · Greedy Priority Queue",
    problemStatement:
      "Given n vertices labeled 0 to n-1, a list of weighted directed edges [u, v, weight] with non-negative weights, and a source vertex src, compute an array of shortest distances from src to every vertex 0..n-1. Use -1 for any unreachable vertex.",
    constraintsHint: "Weights are non-negative integers; graph may be disconnected or contain cycles.",
    optimizationGoal: "Optimal Time",
  },
  {
    id: "coin-change-min",
    title: "Minimum Coins for Target Amount",
    domain: "Dynamic Programming · Unbounded Knapsack",
    problemStatement:
      "Given an array of positive integer coin denominations and a non-negative integer target amount, find the minimum number of coins required to sum exactly to amount. If the amount cannot be formed, return -1.",
    constraintsHint: "Amount of 0 requires 0 coins. Each coin denomination can be used unlimited times.",
    optimizationGoal: "Optimal Time",
  },
];
