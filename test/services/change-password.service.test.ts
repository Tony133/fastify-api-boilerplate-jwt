import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import { Kysely } from 'kysely';
import { ChangePasswordService } from '../../src/modules/change-password/change-password.service';
import { HashingService } from '../../src/shared/hashing/hashing.service';
import { Database } from '../../src/modules/users/users.model';
import { buildDatabase } from '../helper';

// Runs against the real test database (see buildDatabase in ../helper).
describe('ChangePasswordService', () => {
  const hashing = new HashingService();
  const oldPassword = 'OldPassword123!';
  let database: Kysely<Database>;
  let service: ChangePasswordService;
  let userId: string;

  const storedPassword = async () =>
    (
      await database
        .selectFrom('users')
        .select('password')
        .where('id', '=', userId)
        .executeTakeFirstOrThrow()
    ).password;

  before(async () => {
    database = await buildDatabase();
    service = new ChangePasswordService(database, hashing);

    const user = await database
      .insertInto('users')
      .values({
        firstName: 'Mario',
        lastName: 'Rossi',
        email: 'change-password-service@example.com',
        password: await hashing.hash(oldPassword),
        roles: ['USER']
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    userId = user.id;
  });

  after(async () => {
    await database.destroy();
  });

  test('changePassword - should throw error if old password is wrong', async () => {
    await assert.rejects(
      service.changePassword(userId, { oldPassword: 'wrong', newPassword: 'new123456' }),
      (err: any) => {
        assert.strictEqual(err.message, 'Old password does not match');
        assert.strictEqual(err.statusCode, 400);
        return true;
      }
    );
    assert.strictEqual(
      await hashing.compare(oldPassword, await storedPassword()),
      true,
      'password must stay unchanged'
    );
  });

  test('changePassword - should successfully change password when data is correct', async () => {
    const result = await service.changePassword(userId, {
      oldPassword,
      newPassword: 'new_secure_password'
    });

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.message, 'Password updated successfully');
    assert.strictEqual(await hashing.compare('new_secure_password', await storedPassword()), true);
  });

  test('changePassword - should throw 404 if user is not found', async () => {
    await assert.rejects(
      service.changePassword(randomUUID(), { oldPassword: 'any', newPassword: 'any' }),
      { statusCode: 404 }
    );
  });
});
