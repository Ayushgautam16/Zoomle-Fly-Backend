import { describe, expect, it } from 'vitest';
import { isDemoAutoLoginAllowed } from '../../src/modules/auth/auth.service.js';

describe('isDemoAutoLoginAllowed environment matrix', () => {
  it('allows explicit local dev when NODE_ENV=development and flag=true', () => {
    expect(isDemoAutoLoginAllowed({ APP_ENV: 'local', NODE_ENV: 'development', DEMO_AUTO_LOGIN_ENABLED: 'true' })).toBe(true);
  });

  it('denies local when NODE_ENV=production', () => {
    expect(isDemoAutoLoginAllowed({ APP_ENV: 'local', NODE_ENV: 'production', DEMO_AUTO_LOGIN_ENABLED: 'true' })).toBe(false);
  });

  it('allows explicitly isolated staging even when container sets NODE_ENV=production', () => {
    expect(isDemoAutoLoginAllowed({ APP_ENV: 'staging', NODE_ENV: 'production', DEMO_AUTO_LOGIN_ENABLED: 'true' })).toBe(true);
  });

  it('denies staging when STAGING_DEMO_ISOLATION_CONFIRMED=false', () => {
    expect(
      isDemoAutoLoginAllowed({
        APP_ENV: 'staging',
        NODE_ENV: 'production',
        DEMO_AUTO_LOGIN_ENABLED: 'true',
        STAGING_DEMO_ISOLATION_CONFIRMED: 'false',
      }),
    ).toBe(false);
  });

  it('denies staging when DEMO_AUTO_LOGIN_ENABLED is missing or false', () => {
    expect(isDemoAutoLoginAllowed({ APP_ENV: 'staging', NODE_ENV: 'production' })).toBe(false);
    expect(isDemoAutoLoginAllowed({ APP_ENV: 'staging', NODE_ENV: 'production', DEMO_AUTO_LOGIN_ENABLED: 'false' })).toBe(false);
  });

  it('always denies APP_ENV=production regardless of NODE_ENV or flag', () => {
    expect(isDemoAutoLoginAllowed({ APP_ENV: 'production', NODE_ENV: 'development', DEMO_AUTO_LOGIN_ENABLED: 'true' })).toBe(false);
    expect(isDemoAutoLoginAllowed({ APP_ENV: 'production', NODE_ENV: 'staging', DEMO_AUTO_LOGIN_ENABLED: 'true' })).toBe(false);
    expect(isDemoAutoLoginAllowed({ APP_ENV: 'production', NODE_ENV: 'production', DEMO_AUTO_LOGIN_ENABLED: 'true' })).toBe(false);
  });

  it('fails closed for unset or unknown APP_ENV', () => {
    expect(isDemoAutoLoginAllowed({ NODE_ENV: 'development', DEMO_AUTO_LOGIN_ENABLED: 'true' })).toBe(false);
    expect(isDemoAutoLoginAllowed({ APP_ENV: 'qa-random', NODE_ENV: 'development', DEMO_AUTO_LOGIN_ENABLED: 'true' })).toBe(false);
  });
});
