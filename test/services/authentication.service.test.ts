import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import { Kysely } from 'kysely';
import { AuthenticationService } from '../../src/modules/authentication/authentication.service';
import { HashingService } from '../../src/shared/hashing/hashing.service';
import { Database } from '../../src/modules/users/users.model';
import { buildDatabase } from '../helper';

// Runs against the real test database (see buildDatabase in ../helper).
describe('AuthenticationService', () => {
  const hashing = new HashingService();
  const email = 'authentication-service@example.com';
  const password = 'Password123!';
  let database: Kysely<Database>;
  let service: AuthenticationService;
  let userId: string;

  before(async () => {
    database = await buildDatabase();
    service = new AuthenticationService(database, hashing);

    const user = await database
      .insertInto('users')
      .values({
        firstName: 'Mario',
        lastName: 'Rossi',
        email,
        password: await hashing.hash(password),
        roles: ['USER']
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    userId = user.id;
  });

  after(async () => {
    await database.destroy();
  });

  test('login - should throw 401 (generic message) if user is not found', async () => {
    await assert.rejects(
      service.login('authentication-service-unknown@example.com', password),
      (err: any) => {
        // Same status and message as a wrong password: no user enumeration
        assert.strictEqual(err.statusCode, 401);
        assert.strictEqual(err.message, 'Invalid email or password');
        return true;
      }
    );
  });

  test('login - should throw 401 if password is incorrect', async () => {
    await assert.rejects(service.login(email, 'wrong-password'), (err: any) => {
      assert.strictEqual(err.statusCode, 401);
      assert.strictEqual(err.message, 'Invalid email or password');
      return true;
    });
  });

  test('login - should return success and update access date', async () => {
    const result = await service.login(email, password);

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.user.id, userId);

    const stored = await service.getUserData(userId);
    assert.ok(stored.dateOfLastAccess instanceof Date, 'last access date is stored');
  });

  test('getUserData - should throw 404 if user is not found', async () => {
    await assert.rejects(service.getUserData(randomUUID()), (err: any) => {
      assert.strictEqual(err.statusCode, 404);
      assert.strictEqual(err.message, 'User not found');
      return true;
    });
  });
});
