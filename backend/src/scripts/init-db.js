/**
 * Creates the database, tables and service categories.
 * Usage: npm run db:init   (reads DB_* from backend/.env)
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../config/env');

(async () => {
  const { database, ...conn } = config.db;
  const c = await mysql.createConnection({ ...conn, multipleStatements: true });
  const dbDir = path.join(__dirname, '../../../database');
  const rename = (sql) => sql.replace(/\bemcab\b/g, database); // honour a custom DB_NAME
  const run = async (file) => {
    await c.query(rename(fs.readFileSync(path.join(dbDir, file), 'utf8')));
    console.log(`✓ ran database/${file}`);
  };
  await run('schema.sql');
  // Upgrade older databases (only adds columns that are missing).
  const addColumn = async (name, ddl, table = 'bookings') => {
    const [cols] = await c.query(
      `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [database, table, name]
    );
    if (cols.length) return;
    await c.query(`ALTER TABLE \`${database}\`.${table} ${ddl}`);
    console.log(`✓ added ${table}.${name}`);
  };
  await addColumn('for_pets', 'ADD COLUMN for_pets TINYINT(1) NOT NULL DEFAULT 0', 'service_categories');
  await run('seed.sql'); // after the upgrade: the services list uses for_pets
  await addColumn('pet_type', "ADD COLUMN pet_type ENUM('dog','cat','other') NULL AFTER patient_notes");
  await addColumn('pet_name', 'ADD COLUMN pet_name VARCHAR(60) NULL AFTER pet_type');
  await addColumn('pet_id', `ADD COLUMN pet_id INT NULL AFTER pet_name, ADD FOREIGN KEY (pet_id) REFERENCES \`${database}\`.pets(id) ON DELETE SET NULL`);
  await addColumn('kind', "ADD COLUMN kind ENUM('human','vet') NOT NULL DEFAULT 'human' AFTER id", 'hospitals');
  await addColumn('flat_fare', 'ADD COLUMN flat_fare DECIMAL(10,2) NULL AFTER change_fee');
  await addColumn(
    'parent_booking_id',
    `ADD COLUMN parent_booking_id INT NULL AFTER flat_fare, ADD FOREIGN KEY (parent_booking_id) REFERENCES \`${database}\`.bookings(id)`
  );
  await addColumn('is_sos', 'ADD COLUMN is_sos TINYINT(1) NOT NULL DEFAULT 0 AFTER parent_booking_id');
  const userCols = [
    ['avatar', 'MEDIUMBLOB NULL'], ['avatar_type', 'VARCHAR(20) NULL'], ['avatar_key', 'CHAR(24) NULL UNIQUE'],
    ['blood_group', 'VARCHAR(5) NULL'], ['allergies', 'VARCHAR(255) NULL'], ['medical_conditions', 'VARCHAR(255) NULL'],
    ['emergency_contact_name', 'VARCHAR(120) NULL'], ['emergency_contact_phone', 'VARCHAR(20) NULL'],
    ['blood_donor', 'TINYINT(1) NOT NULL DEFAULT 0'], ['password_changed_at', 'INT UNSIGNED NULL'],
    ['last_donated_at', 'DATE NULL'], ['donations_count', 'INT NOT NULL DEFAULT 0'],
  ];
  for (const [name, type] of userCols) await addColumn(name, `ADD COLUMN ${name} ${type}`, 'users');
  await addColumn('payout_upi', 'ADD COLUMN payout_upi VARCHAR(100) NULL AFTER location_updated_at', 'drivers');
  const bankCols = [['bank_holder', 'VARCHAR(120) NULL'], ['bank_name', 'VARCHAR(80) NULL'], ['bank_ifsc', 'CHAR(11) NULL'],
    ['bank_account_enc', 'VARCHAR(255) NULL'], ['bank_last4', 'CHAR(4) NULL'], ['bank_updated_at', 'DATETIME NULL']];
  for (const [name, type] of bankCols) await addColumn(name, `ADD COLUMN ${name} ${type}`, 'drivers');
  const bloodCols = [['units_needed', 'TINYINT NOT NULL DEFAULT 1'], ['donors_alerted', 'INT NOT NULL DEFAULT 0'], ['alerted_at', 'DATETIME NULL']];
  for (const [name, type] of bloodCols) await addColumn(name, `ADD COLUMN ${name} ${type} AFTER hospital`, 'blood_requests');
  await addColumn('status', `ADD COLUMN status ENUM('offered','donated','not_needed') NOT NULL DEFAULT 'offered' AFTER donor_id`, 'blood_responses');
  await addColumn('marked_at', 'ADD COLUMN marked_at DATETIME NULL AFTER status', 'blood_responses');
  await addColumn('payout_id', 'ADD COLUMN payout_id INT NULL AFTER final_fare, ADD INDEX idx_bookings_payout (driver_id, payout_id)');
  // Hospitals and vet clinics: replace the whole list from the two JSON files (bookings keep their own copy of the name).
  const list = (file, kind) => JSON.parse(fs.readFileSync(path.join(dbDir, file), 'utf8')).map((h) => ({ ...h, kind }));
  const hospitals = list('hospitals.json', 'human');
  const vets = list('vets.json', 'vet');
  const cols = ['kind', 'name', 'type', 'speciality', 'emergency', 'beds', 'phone', 'website', 'address', 'area', 'pincode', 'lat', 'lng', 'priority'];
  await c.beginTransaction();
  await c.query('DELETE FROM hospitals');
  await c.query(`INSERT INTO hospitals (${cols.join(',')}) VALUES ?`, [[...hospitals, ...vets].map((h) => cols.map((k) => h[k] ?? null))]);
  await c.commit();
  console.log(`✓ loaded ${hospitals.length} hospitals and ${vets.length} vet clinics`);
  await c.end();
  console.log(`Database "${database}" is ready.`);
})().catch((e) => {
  console.error('Database init failed:', e.message);
  process.exit(1);
});
