import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import { Kysely } from 'kysely';
import { UsersService } from '../../src/modules/users/users.service';
import { HashingService } from '../../src/shared/hashing/hashing.service';
import { Database } from '../../src/modules/users/users.model';
import { buildDatabase } from '../helper';

// Runs against the real test database (see buildDatabase in ../helper).
describe('UsersService', () => {
  const hashing = new HashingService();
  let database: Kysely<Database>;
  let service: UsersService;

  const userInput = (email: string) => ({
    firstName: 'Mario',
    lastName: 'Rossi',
    email,
    password: 'Password123!'
  });

  before(async () => {
    database = await buildDatabase();
    service = new UsersService(database, hashing);
  });

  after(async () => {
    await database.destroy();
  });

  test('createUser - should hash the password and assign the USER role', async () => {
    const input = userInput('users-service-create@example.com');

    const created = await service.createUser(input);

    assert.ok(created.id);
    assert.strictEqual(created.email, input.email);
    assert.notStrictEqual(created.password, input.password, 'plain password must never be stored');
    assert.strictEqual(await hashing.compare(input.password, created.password), true);
    assert.deepStrictEqual(created.roles, ['USER']);
    assert.ok(created.dateOfRegistration instanceof Date);

    const stored = await database
      .selectFrom('users')
      .selectAll()
      .where('id', '=', created.id)
      .executeTakeFirstOrThrow();
    assert.strictEqual(stored.email, input.email);
  });

  test('createUser - should throw 409 if the email is already in use', async () => {
    const input = userInput('users-service-duplicate@example.com');
    await service.createUser(input);

    await assert.rejects(service.createUser(input), (err: any) => {
      assert.strictEqual(err.statusCode, 409);
      assert.strictEqual(err.message, 'Email already in use');
      return true;
    });

    const rows = await database
      .selectFrom('users')
      .select('id')
      .where('email', '=', input.email)
      .execute();
    assert.strictEqual(rows.length, 1, 'must not insert anything');
  });

  test('getUsers - should return the first page and the total by default', async () => {
    const created = await service.createUser(userInput('users-service-list@example.com'));

    const { items, total } = await service.getUsers();
    const { count } = await database
      .selectFrom('users')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .executeTakeFirstOrThrow();

    assert.strictEqual(total, Number(count));
    assert.strictEqual(items.length, total, 'fewer users than one page: all of them are returned');
    assert.ok(items.some((user) => user.id === created.id));
  });

  test('getUsers - should return pages that do not overlap, oldest registration first', async () => {
    for (const name of ['a', 'b', 'c']) {
      await service.createUser(userInput(`users-service-page-${name}@example.com`));
    }
    const everyone = await database
      .selectFrom('users')
      .select('id')
      .orderBy('dateOfRegistration', 'asc')
      .orderBy('id', 'asc')
      .execute();

    const first = await service.getUsers({ page: 1, limit: 2 });
    const second = await service.getUsers({ page: 2, limit: 2 });

    assert.strictEqual(first.total, everyone.length, 'the total counts every user, not the page');
    assert.strictEqual(second.total, everyone.length);
    assert.deepStrictEqual(
      [...first.items, ...second.items].map((user) => user.id),
      everyone.slice(0, 4).map((user) => user.id)
    );
  });

  test('getUsers - should return an empty page past the last user', async () => {
    const { items, total } = await service.getUsers({ page: 1000, limit: 100 });

    assert.deepStrictEqual(items, []);
    assert.ok(total > 0, 'the total is still reported');
  });

  test('getUserById - should return the user when it exists', async () => {
    const created = await service.createUser(userInput('users-service-get@example.com'));

    assert.deepStrictEqual(await service.getUserById(created.id), created);
  });

  test('getUserById - should throw 404 when the user does not exist', async () => {
    await assert.rejects(service.getUserById(randomUUID()), (err: any) => {
      assert.strictEqual(err.statusCode, 404);
      assert.strictEqual(err.message, 'User not found');
      return true;
    });
  });

  test('updateUser - should update and return the user', async () => {
    const created = await service.createUser(userInput('users-service-update@example.com'));

    const updated = await service.updateUser(created.id, { firstName: 'Tony' });

    assert.strictEqual(updated.firstName, 'Tony');
    assert.strictEqual(updated.lastName, created.lastName, 'other fields are untouched');
    assert.strictEqual((await service.getUserById(created.id)).firstName, 'Tony');
  });

  test('updateUser - should throw 404 when the user does not exist', async () => {
    await assert.rejects(service.updateUser(randomUUID(), { firstName: 'X' }), (err: any) => {
      assert.strictEqual(err.statusCode, 404);
      return true;
    });
  });

  test('deleteUser - should delete the user', async () => {
    const created = await service.createUser(userInput('users-service-delete@example.com'));

    await service.deleteUser(created.id);

    await assert.rejects(service.getUserById(created.id), { statusCode: 404 });
  });

  test('deleteUser - should throw 404 when no row was deleted', async () => {
    await assert.rejects(service.deleteUser(randomUUID()), (err: any) => {
      assert.strictEqual(err.statusCode, 404);
      assert.strictEqual(err.message, 'User not found');
      return true;
    });
  });
});
