/**
 * Create the SUPER ADMIN login — run ONLY on the server terminal (or locally).
 *
 *   cd /www/wwwroot/fintax/backend
 *   node dist/scripts/createSuperAdmin.js superadmin@email.com
 *     -> asks for the password (min 8 characters) and a name
 *
 * The super admin only sees the list of admins and can create new admins
 * (each admin then has its own staff and clients). It never sees client data.
 * Running it again for the same e-mail only sets a new password.
 * The password is not stored in the code or in git. Not reachable from the website or the app.
 */
import readline from 'readline';
import { pool } from '../services/pgClient.js';
import { authService } from '../services/authService.js';
import { tenantService } from '../services/tenantService.js';

function ask(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function main(): Promise<number> {
  const email = String(process.argv[2] || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    console.log('Usage: node dist/scripts/createSuperAdmin.js <email> [password] [name]');
    return 1;
  }
  // makes sure the tenant column exists and existing staff/clients are given to the main admin
  await tenantService.init();

  let password = String(process.argv[3] || '');
  if (!password) password = (await ask('Password (min 8 characters): ')).trim();
  if (password.length < 8) {
    console.log('Password too short (min 8 characters). Nothing changed.');
    return 1;
  }

  const existing = await pool.query(`SELECT id, role FROM users WHERE LOWER(TRIM(email)) = $1`, [email]);
  const hash = authService.hashPassword(password);
  if (existing.rows.length) {
    const u = existing.rows[0];
    if (String(u.role).toUpperCase() !== 'SUPERADMIN') {
      console.log(`${email} already exists as ${u.role}. Use another e-mail for the super admin. Nothing changed.`);
      return 1;
    }
    await pool.query(`UPDATE users SET password_hash = $1, is_active = TRUE WHERE id = $2`, [hash, u.id]);
    console.log(`Super admin ${email}: password updated.`);
    return 0;
  }

  let name = String(process.argv[4] || '').trim();
  if (!name) name = (await ask('Name [Super Admin]: ')).trim() || 'Super Admin';
  const id = `user_superadmin_${Date.now()}`;
  await pool.query(
    `INSERT INTO users (id, email, password_hash, role, name, is_active, first_login_done, privacy_accepted_at, tenant_id)
     VALUES ($1, $2, $3, 'SUPERADMIN', $4, TRUE, TRUE, NOW(), NULL)`,
    [id, email, hash, name]
  );
  await pool
    .query(
      `INSERT INTO audit_logs (id, user_id, action, resource_type, ip_address, details_json) VALUES ($1, $2, $3, $4, $5, $6)`,
      [`log_${Date.now()}_cli`, id, 'SUPERADMIN_CREATED', 'USERS', 'cli', JSON.stringify({ email })]
    )
    .catch(() => {});
  console.log(`Super admin created: ${email} (${id})`);
  return 0;
}

main()
  .then(async (code) => {
    await pool.end().catch(() => {});
    process.exit(code);
  })
  .catch(async (err) => {
    console.error('Failed:', err?.message || err);
    await pool.end().catch(() => {});
    process.exit(1);
  });
