import { safeStorage } from 'electron';

// Шифрование секретов системным хранилищем (Связка ключей macOS, DPAPI Windows, libsecret Linux).
// Без доступного хранилища секрет не сохраняется: лучше попросить ввести заново, чем держать открытым текстом
export class SecretBox {
  public available(): boolean {
    return safeStorage.isEncryptionAvailable();
  }

  public seal(secret: string): string {
    return safeStorage.encryptString(secret).toString('base64');
  }

  public open(sealed: string): string | null {
    try {
      return safeStorage.decryptString(Buffer.from(sealed, 'base64'));
    } catch {
      return null;
    }
  }
}
