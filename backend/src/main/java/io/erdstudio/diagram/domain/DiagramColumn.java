package io.erdstudio.diagram.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** A column of a diagram table. Identifiers are supplied by the client. */
@Entity
@Table(name = "diagram_column")
public class DiagramColumn {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "table_id", nullable = false, updatable = false)
    private UUID tableId;

    @Column(name = "name", nullable = false, length = 63)
    private String name;

    @Column(name = "data_type", nullable = false, length = 64)
    private String dataType;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "type_args", nullable = false, columnDefinition = "jsonb")
    private String typeArgs;

    @Column(name = "ordinal", nullable = false)
    private int ordinal;

    @Column(name = "is_primary_key", nullable = false)
    private boolean primaryKey;

    @Column(name = "is_nullable", nullable = false)
    private boolean nullable;

    @Column(name = "is_unique", nullable = false)
    private boolean unique;

    @Column(name = "is_identity", nullable = false)
    private boolean identity;

    @Column(name = "default_value")
    private String defaultValue;

    @Column(name = "comment")
    private String comment;

    protected DiagramColumn() {
        // JPA
    }

    public DiagramColumn(UUID id, UUID tableId, String name, String dataType, String typeArgs,
                         int ordinal, boolean primaryKey, boolean nullable, boolean unique,
                         boolean identity, String defaultValue, String comment) {
        this.id = id;
        this.tableId = tableId;
        this.name = name;
        this.dataType = dataType;
        this.typeArgs = typeArgs;
        this.ordinal = ordinal;
        this.primaryKey = primaryKey;
        this.nullable = nullable;
        this.unique = unique;
        this.identity = identity;
        this.defaultValue = defaultValue;
        this.comment = comment;
    }

    public UUID getId() {
        return id;
    }

    public UUID getTableId() {
        return tableId;
    }

    public String getName() {
        return name;
    }

    public String getDataType() {
        return dataType;
    }

    public String getTypeArgs() {
        return typeArgs;
    }

    public int getOrdinal() {
        return ordinal;
    }

    public boolean isPrimaryKey() {
        return primaryKey;
    }

    public boolean isNullable() {
        return nullable;
    }

    public boolean isUnique() {
        return unique;
    }

    public boolean isIdentity() {
        return identity;
    }

    public String getDefaultValue() {
        return defaultValue;
    }

    public String getComment() {
        return comment;
    }
}
