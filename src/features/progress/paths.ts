// The Planner opened with a subject chosen, for "Practise Physical Sciences".
export function practisePath(subjectId: string): string {
  return `/app/planner?subject=${encodeURIComponent(subjectId)}`
}
