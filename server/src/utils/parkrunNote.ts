// Parkruns are stored as goal entries whose note looks like "parkrun | Event | m:ss"
// ("import:parkrun | ..." when created by a file import).
export function parseParkrunNote(note: string | null): { event: string | null; time: string | null } {
  // Older notes may still carry a run number ("Event #270"); it is ignored
  const m = note?.match(/^(?:import:)?parkrun \| ([^|#]*?)(?: #\d+)?(?: \| (\d+:\d{2}(?::\d{2})?))?$/)
  return { event: m ? m[1].trim() : null, time: m && m[2] ? m[2] : null }
}
