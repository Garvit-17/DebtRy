import { describe, it, expect } from 'vitest';
import { createUserSchema, updateUserSchema } from './schema.js';

const valid = {
  firstName: 'Asha',
  lastName: 'Rao',
  employeeId: 'E100',
  mobile: '9876543210',
  email: '  Asha.Rao@Example.com ',
  password: 'Passw0rd1',
  role: 'maker',
};

const fieldsWithErrors = (r) => r.error.issues.map((i) => i.path.join('.'));

describe('createUserSchema', () => {
  it('accepts a valid maker and normalises the email', () => {
    const r = createUserSchema.safeParse(valid);
    expect(r.success).toBe(true);
    expect(r.data.email).toBe('asha.rao@example.com');
    expect(r.data.designation ?? null).toBeNull();
  });

  it('rejects weak passwords', () => {
    for (const password of ['short1', 'allletters', '12345678']) {
      const r = createUserSchema.safeParse({ ...valid, password });
      expect(r.success).toBe(false);
      expect(fieldsWithErrors(r)).toContain('password');
    }
  });

  it('checker must have a designation', () => {
    const r = createUserSchema.safeParse({ ...valid, role: 'checker' });
    expect(r.success).toBe(false);
    expect(fieldsWithErrors(r)).toContain('designation');
    expect(
      createUserSchema.safeParse({ ...valid, role: 'checker', designation: 'ZCM' }).success,
    ).toBe(true);
  });

  it('maker and admin must not have a designation', () => {
    for (const role of ['maker', 'admin']) {
      const r = createUserSchema.safeParse({ ...valid, role, designation: 'ACM' });
      expect(r.success).toBe(false);
      expect(fieldsWithErrors(r)).toContain('designation');
    }
  });

  it('rejects unknown designation, bad mobile, bad email and missing names', () => {
    expect(
      createUserSchema.safeParse({ ...valid, role: 'checker', designation: 'XYZ' }).success,
    ).toBe(false);
    expect(fieldsWithErrors(createUserSchema.safeParse({ ...valid, mobile: '123' }))).toContain(
      'mobile',
    );
    expect(fieldsWithErrors(createUserSchema.safeParse({ ...valid, email: 'nope' }))).toContain(
      'email',
    );
    expect(fieldsWithErrors(createUserSchema.safeParse({ ...valid, firstName: ' ' }))).toContain(
      'firstName',
    );
  });
});

describe('updateUserSchema', () => {
  it('allows partial updates and an optional password that follows the same rule', () => {
    expect(updateUserSchema.safeParse({ firstName: 'New' }).success).toBe(true);
    expect(updateUserSchema.safeParse({ password: 'weak' }).success).toBe(false);
    expect(updateUserSchema.safeParse({ password: 'Better123' }).success).toBe(true);
  });
});
