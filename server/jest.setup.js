// Tests must never touch the real database: point them at a throwaway folder.
const fs = require('fs')
const os = require('os')
const path = require('path')
process.env.DB_PATH = fs.mkdtempSync(path.join(os.tmpdir(), 'tracker-test-'))
