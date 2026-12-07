import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { Kysely } from 'kysely';
import { ForgotPasswordService } from '../../src/modules/forgot-password/forgot-password.service';
import { HashingService } from '../../src/shared/hashing/hashing.service';
import { Database } from '../../src/modules/users/users.model';
import { buildDatabase } from '../helper';

// Runs against the real test database (see buildDatabase in ../helper). Only
// the mailer is replaced: it is an external SMTP server, not part of the system
// under test.
describe('ForgotPasswordService', () => {
  const hashing = new HashingService();
  const email = 'forgot-password-service@example.com';
  const originalPassword = 'Password123!';
  let database: Kysely<Database>;

  const sentMails: any[] = [];
  const mailer: any = {
    sendMail: async (options: unknown) => { sentMails.push(options); }
  };
  const failingMailer: any = {
    sendMail: async () => { throw new Error('SMTP down'); }
  };

  const storedPassword = async () =>
    (
      await database
        .selectFrom('users')
        .select('password')
        .where('email', '=', email)
        .executeTakeFirstOrThrow()
    ).password;

  before(async () => {
    database = await buildDatabase();
    await database
      .insertInto('users')
      .values({
        firstName: 'Mario',
        lastName: 'Rossi',
        email,
        password: await hashing.hash(originalPassword),
        roles: ['USER']
      })
      .execute();
  });

  after(async () => {
    await database.destroy();
  });

  test('forgotPassword - should NOT overwrite the password if the email cannot be sent', async () => {
    const errors: unknown[] = [];
    const logger: any = { info: () => {}, error: (o: unknown) => errors.push(o) };
    const service = new ForgotPasswordService(database, hashing, failingMailer, logger);

    await assert.rejects(service.forgotPassword({ email }), { statusCode: 500 });

    assert.strictEqual(
      await hashing.compare(originalPassword, await storedPassword()),
      true,
      'password must stay unchanged when the email fails'
    );
    assert.strictEqual(errors.length, 1, 'the SMTP failure is logged');
  });

  test('forgotPassword - should throw 500 on SMTP failure even without a logger', async () => {
    const service = new ForgotPasswordService(database, hashing, failingMailer);

    await assert.rejects(service.forgotPassword({ email }), { statusCode: 500 });
  });

  test('forgotPassword - should answer like the success case if user does not exist', async () => {
    sentMails.length = 0;
    const logs: unknown[] = [];
    const logger: any = { info: (o: unknown) => logs.push(o), error: (o: unknown) => logs.push(o) };
    const service = new ForgotPasswordService(database, hashing, mailer, logger);

    const result = await service.forgotPassword({ email: 'forgot-password-nobody@example.com' });

    // No user enumeration: same shape/message as the success case, and no email sent
    assert.strictEqual(result.success, true);
    assert.strictEqual(sentMails.length, 0);
    assert.strictEqual(logs.length, 1, 'the unknown email is logged');
  });

  test('forgotPassword - should work without a logger', async () => {
    const service = new ForgotPasswordService(database, hashing, mailer);

    const result = await service.forgotPassword({ email: 'forgot-password-nobody@example.com' });
    assert.strictEqual(result.success, true);
  });

  test('forgotPassword - should email a temporary password and store its hash', async () => {
    sentMails.length = 0;
    const service = new ForgotPasswordService(database, hashing, mailer);

    const result = await service.forgotPassword({ email });

    assert.strictEqual(result.success, true);
    assert.strictEqual(
      result.message,
      'If an account exists for this email, a temporary password has been sent'
    );
    assert.strictEqual(sentMails.length, 1);
    assert.strictEqual(sentMails[0].to, email);

    const temporaryPassword = /<b>([0-9a-f]+)<\/b>/.exec(sentMails[0].html)?.[1];
    assert.ok(temporaryPassword, 'the email contains the temporary password');
    assert.strictEqual(await hashing.compare(temporaryPassword, await storedPassword()), true);
  });
});
