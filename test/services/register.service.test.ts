import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { Kysely } from 'kysely';
import { RegisterService } from '../../src/modules/register/register.service';
import { HashingService } from '../../src/shared/hashing/hashing.service';
import { Database } from '../../src/modules/users/users.model';
import { buildDatabase } from '../helper';

// Runs against the real test database (see buildDatabase in ../helper).
describe('RegisterService', () => {
  const hashing = new HashingService();
  let database: Kysely<Database>;
  let service: RegisterService;

  before(async () => {
    database = await buildDatabase();
    service = new RegisterService(database, hashing);
  });

  after(async () => {
    await database.destroy();
  });

  test('register - should successfully create a new user', async () => {
    const data = {
      email: 'register-service-new@example.com',
      password: 'Password123!',
      firstName: 'John',
      lastName: 'Doe'
    };

    const result = await service.register(data);

    assert.ok(result.id);
    assert.strictEqual(result.email, data.email);
    assert.deepStrictEqual(result.roles, ['USER']);
    assert.strictEqual(await hashing.compare(data.password, result.password), true);
  });

  test('register - should throw 409 if user already exists', async () => {
    const data = {
      email: 'register-service-existing@example.com',
      password: 'Password123!',
      firstName: 'John',
      lastName: 'Doe'
    };
    await service.register(data);

    await assert.rejects(service.register(data), (err: any) => {
      assert.strictEqual(err.statusCode, 409);
      assert.strictEqual(err.message, 'User already registered');
      return true;
    });
  });

  test('register - should throw 400 if the password is missing', async () => {
    const data = {
      firstName: 'No',
      lastName: 'Pass',
      email: 'register-service-nopass@example.com',
      password: ''
    };

    await assert.rejects(service.register(data), (err: any) => {
      assert.strictEqual(err.statusCode, 400);
      assert.strictEqual(err.message, 'Password is required');
      return true;
    });

    const stored = await database
      .selectFrom('users')
      .select('id')
      .where('email', '=', data.email)
      .executeTakeFirst();
    assert.strictEqual(stored, undefined, 'must not insert anything');
  });
});
