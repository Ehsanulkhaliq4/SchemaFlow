import type { ColumnDto, DiagramDocumentDto, TableDto } from '../../core/api/api.models';
import { emptyDocument, newRelationship } from './diagram.commands';
import {
  suggestRelationships,
  suggestionPreviewColor,
  suggestionToRelationship,
} from './relationship-suggestions';

function column(
  id: string,
  name: string,
  dataType: string,
  options: Partial<ColumnDto> = {},
): ColumnDto {
  return {
    id,
    name,
    dataType,
    typeArgs: {},
    ordinal: 0,
    primaryKey: false,
    nullable: true,
    unique: false,
    identity: false,
    defaultValue: null,
    comment: null,
    ...options,
  };
}

function table(id: string, name: string, columns: ColumnDto[]): TableDto {
  return {
    id,
    name,
    description: null,
    x: 0,
    y: 0,
    width: 260,
    height: null,
    fillColor: null,
    columns,
  };
}

function documentWith(tables: TableDto[]): DiagramDocumentDto {
  return { ...emptyDocument('diagram', 'project', 'Test'), tables };
}

describe('relationship suggestion engine', () => {
  it('suggests conventional foreign keys with cardinality, confidence, and reasoning', () => {
    const document = documentWith([
      table('users', 'users', [
        column('users-id', 'id', 'UUID', { primaryKey: true, nullable: false, unique: true }),
        column('users-email', 'email', 'VARCHAR(255)'),
      ]),
      table('orders', 'orders', [
        column('orders-id', 'id', 'UUID', { primaryKey: true, nullable: false, unique: true }),
        column('orders-user-id', 'user_id', 'UUID', { nullable: false }),
      ]),
    ]);
    const suggestions = suggestRelationships(document);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({
      sourceTableName: 'orders',
      sourceColumnName: 'user_id',
      targetTableName: 'users',
      targetColumnName: 'id',
      kind: 'DATABASE',
      cardinality: 'MANY_TO_ONE',
      optional: false,
      selfReference: false,
      confidenceLevel: 'high',
    });
    expect(suggestions[0].reasons.join(' ')).toContain('user_id');
    expect(suggestionPreviewColor(suggestions[0])).toBe('#2563eb');
  });

  it('detects self-referencing hierarchies and one-to-one unique foreign keys', () => {
    const document = documentWith([
      table('employees', 'employees', [
        column('employees-id', 'id', 'BIGINT', { primaryKey: true, nullable: false, unique: true }),
        column('employees-manager', 'manager_id', 'BIGINT'),
      ]),
      table('profiles', 'profiles', [
        column('profiles-id', 'id', 'BIGINT', { primaryKey: true, nullable: false, unique: true }),
        column('profiles-user', 'user_id', 'BIGINT', {
          nullable: false,
          unique: true,
        }),
      ]),
      table('users', 'users', [
        column('users-id', 'id', 'BIGINT', { primaryKey: true, nullable: false, unique: true }),
      ]),
    ]);
    const suggestions = suggestRelationships(document);
    const self = suggestions.find((item) => item.selfReference);
    expect(self).toMatchObject({
      sourceTableName: 'employees',
      sourceColumnName: 'manager_id',
      targetTableName: 'employees',
      targetColumnName: 'id',
    });
    const oneToOne = suggestions.find(
      (item) => item.sourceTableName === 'profiles' && item.sourceColumnName === 'user_id',
    );
    expect(oneToOne).toMatchObject({
      cardinality: 'ONE_TO_ONE',
      identifying: false,
    });
  });

  it('honors explicit column metadata and skips existing or incompatible links', () => {
    const document = documentWith([
      table('accounts', 'accounts', [
        column('accounts-id', 'id', 'UUID', { primaryKey: true, nullable: false, unique: true }),
      ]),
      table('ledger', 'ledger', [
        column('ledger-id', 'id', 'UUID', { primaryKey: true, nullable: false, unique: true }),
        column('ledger-account', 'owner_ref', 'UUID', {
          nullable: false,
          comment: null,
        }),
        column('ledger-bad', 'account_id', 'INTEGER'),
      ]),
    ]);
    document.canvas.columnMeta = {
      'ledger-account': {
        foreignKey: true,
        comment: null,
        metadata: { referencesTable: 'accounts', referencesColumn: 'accounts-id' },
      },
    };
    const suggestions = suggestRelationships(document);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({
      sourceColumnName: 'owner_ref',
      targetColumnName: 'id',
      confidence: 96,
    });
    // Accepting the explicit suggestion once removes it from future suggestions.
    const added = suggestionToRelationship(suggestions[0]);
    const updated = { ...document, relationships: [newRelationship('ledger', 'ledger-account', 'accounts', 'accounts-id')] };
    expect(suggestRelationships(updated).some((item) => item.sourceColumnName === 'owner_ref')).toBe(false);
    expect(added.sourceTableId).toBe('ledger');
  });

  it('suggests many-to-many logical joins through a junction table', () => {
    const document = documentWith([
      table('users', 'users', [
        column('users-id', 'id', 'UUID', { primaryKey: true, nullable: false, unique: true }),
      ]),
      table('roles', 'roles', [
        column('roles-id', 'id', 'UUID', { primaryKey: true, nullable: false, unique: true }),
      ]),
      table('user_roles', 'user_roles', [
        column('ur-user', 'user_id', 'UUID', { primaryKey: true, nullable: false }),
        column('ur-role', 'role_id', 'UUID', { primaryKey: true, nullable: false }),
      ]),
    ]);
    const suggestions = suggestRelationships(document);
    const many = suggestions.find((item) => item.manyToMany);
    expect(many).toMatchObject({
      sourceTableName: 'roles',
      targetTableName: 'users',
      targetColumnName: 'id',
      sourceColumnName: 'id',
      kind: 'APPLICATION',
      cardinality: 'MANY_TO_MANY',
      junctionTableName: 'user_roles',
    });
    expect(suggestions.some((item) => item.sourceTableName === 'user_roles')).toBe(true);
    expect(suggestionPreviewColor(many!)).toBe('#7c3aed');
    // Once the junction foreign keys exist, the implied N:M shortcut is not suggested again.
    const linked = {
      ...document,
      relationships: [
        newRelationship('user_roles', 'ur-user', 'users', 'users-id'),
        newRelationship('user_roles', 'ur-role', 'roles', 'roles-id'),
      ],
    };
    expect(suggestRelationships(linked).some((item) => item.manyToMany)).toBe(false);
  });
});
