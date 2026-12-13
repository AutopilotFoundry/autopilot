import { Column, Entity, PrimaryColumn } from 'typeorm';

// Настройки приложения ключ — JSON: новая настройка не требует миграции
@Entity('settings')
export class SettingOrmEntity {
  @PrimaryColumn({ type: 'varchar' })
  public key: string;

  @Column({ type: 'text' })
  public value: string;
}
