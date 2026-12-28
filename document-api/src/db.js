const { Pool } = require('pg');
require('dotenv').config();

// Khởi tạo Connection Pool để tái sử dụng kết nối tới PostgreSQL
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10, // Tối đa 10 kết nối đồng thời
  idleTimeoutMillis: 30000, // Đóng kết nối rảnh sau 30 giây
  connectionTimeoutMillis: 5000, // Timeout nếu không kết nối được sau 5 giây
});

// Bắt lỗi kết nối bất ngờ từ phía DB để không làm sập tiến trình Node.js
pool.on('error', (err) => {
  console.error('[DB] Unexpected error on idle client:', err.message);
});

/**
 * Kiểm tra kết nối tới PostgreSQL với cơ chế Retry (thử lại)
 */
async function waitForDB(retries = 5, delayMs = 2000) {
  for (let i = 1; i <= retries; i++) {
    try {
      await pool.query('SELECT 1');
      console.log('[DB] PostgreSQL connected successfully.');
      return;
    } catch (err) {
      console.warn(`[DB] Connection attempt ${i}/${retries} failed: ${err.message}`);
      if (i === retries) {
        throw new Error('Could not connect to PostgreSQL after multiple attempts.');
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

/**
 * Tự động khởi tạo bảng và chỉ mục (Indexes) nếu chưa tồn tại
 */
async function initDB() {
  await waitForDB();

  // 1. Bảng lưu thông tin chính của tài liệu
  await pool.query(`
    CREATE TABLE IF NOT EXISTS documents (
      id SERIAL PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      creator VARCHAR(100) NOT NULL,
      approver VARCHAR(100) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'Draft'
        CHECK (status IN ('Draft', 'Submitted', 'Approved', 'Rejected')),
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  // 2. Bảng lưu lịch sử chuyển đổi trạng thái (Audit Log)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS document_history (
      id SERIAL PRIMARY KEY,
      document_id INT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      from_status VARCHAR(20),
      to_status VARCHAR(20) NOT NULL,
      actor VARCHAR(100) NOT NULL,
      note TEXT DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  // 3. Tạo Index để tăng tốc độ lọc và tra cứu lịch sử
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);
    CREATE INDEX IF NOT EXISTS idx_documents_approver ON documents(approver);
    CREATE INDEX IF NOT EXISTS idx_history_document_id ON document_history(document_id);
  `);

  console.log('[DB] Schema and indexes initialized successfully.');
}

module.exports = { pool, initDB };