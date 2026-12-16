/**
 * Emergency password reset — run ONLY on the server terminal.
 *
 *   cd /www/wwwroot/fintax/backend
 *   node dist/scripts/resetPassword.js admin@email.com
 *     -> asks for the new password (min 8 characters)
 *
 * Can be used for any login (ADMIN / STAFF / CLIENT) identified by e-mail,
 * user id or client number. The change is written to audit_logs as
 * "CLI_PASSWORD_RESET". Not reachable from the website or the app.
 */
import readline from 'readline';
import { pool } from '../services/pgClient.js';
import { authService } from '../services/authService.js';
import { revokeAllForUser } from '../services/refreshTokenService.js';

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
  const identifier = String(process.argv[2] || '').trim().toLowerCase();
  if (!identifier) {
    console.log('Usage: node dist/scripts/resetPassword.js <email | user id | client number> [newPassword]');
    return 1;
  }

  const userRes = await pool.query(
    `SELECT id, email, name, role, is_active
       FROM users
      WHERE LOWER(TRIM(email)) = $1
         OR LOWER(id) = $1
         OR LOWER(TRIM(COALESCE(client_number, ''))) = $1`,
    [identifier]
  );
  if (userRes.rows.length === 0) {
    console.log(`No user found for "${identifier}".`);
    return 1;
  }
  if (userRes.rows.length > 1) {
    console.log('More than one user matches. Use the exact e-mail or user id:');
    for (const u of userRes.rows) console.log(`  ${u.id}  ${u.email}  ${u.role}`);
    return 1;
  }
  const user = userRes.rows[0];
  console.log(`User: ${user.name} <${user.email}>  role=${user.role}  active=${user.is_active}`);

  let newPassword = String(process.argv[3] || '');
  if (!newPassword) {
    newPassword = (await ask('New password (min 8 characters): ')).trim();
  }
  if (newPassword.length < 8) {
    console.log('Password too short (min 8 characters). Nothing changed.');
    return 1;
  }

  const confirm = (await ask(`Set new password for ${user.email}? Type YES: `)).trim();
  if (confirm !== 'YES') {
    console.log('Cancelled. Nothing changed.');
    return 1;
  }

  await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [
    authService.hashPassword(newPassword),
    user.id,
  ]);
  await revokeAllForUser(user.id, 'cli_password_reset');

  try {
    const logId = `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    await pool.query(
      `INSERT INTO audit_logs (id, user_id, action, resource_type, ip_address, details_json, timestamp)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)`,
      [
        logId,
        'server-cli',
        'CLI_PASSWORD_RESET',
        'AUTH',
        'server-terminal',
        JSON.stringify({ target_user_id: user.id, target_email: user.email, target_role: user.role }),
      ]
    );
  } catch (err) {
    console.warn('Password changed, but the audit log entry failed:', (err as Error)?.message || err);
  }

  console.log(`Done. ${user.email} can now log in with the new password.`);
  if (!user.is_active) {
    console.log('Note: this account is DEACTIVATED. Activate it in User Management to allow login.');
  }
  return 0;
}

main()
  .then(async (code) => {
    await pool.end().catch(() => {});
    process.exit(code);
  })
  .catch(async (err) => {
    console.error('Reset failed:', (err as Error)?.message || err);
    await pool.end().catch(() => {});
    process.exit(1);
  });
