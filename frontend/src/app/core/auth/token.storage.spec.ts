import { TestBed } from '@angular/core/testing';
import { TokenStorage } from './token.storage';

describe('TokenStorage', () => {
  let storage: TokenStorage;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    storage = TestBed.inject(TokenStorage);
  });

  afterEach(() => localStorage.clear());

  it('saves, reads and clears tokens', () => {
    expect(storage.hasAccessToken).toBe(false);

    storage.save('access', 'refresh');
    expect(storage.accessToken).toBe('access');
    expect(storage.refreshToken).toBe('refresh');
    expect(storage.hasAccessToken).toBe(true);

    storage.updateAccessToken('new-access');
    expect(storage.accessToken).toBe('new-access');
    expect(storage.refreshToken).toBe('refresh');

    storage.clear();
    expect(storage.accessToken).toBeNull();
    expect(storage.refreshToken).toBeNull();
  });
});
