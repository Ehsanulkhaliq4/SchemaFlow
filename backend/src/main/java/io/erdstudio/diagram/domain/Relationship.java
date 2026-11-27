package io.erdstudio.diagram.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

/** A database-level or application-level relationship between two diagram tables. */
@Entity
@Table(name = "relationship")
public class Relationship {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "diagram_id", nullable = false, updatable = false)
    private UUID diagramId;

    @Column(name = "kind", nullable = false, length = 16)
    private String kind;

    @Column(name = "name", length = 120)
    private String name;

    @Column(name = "cardinality", nullable = false, length = 20)
    private String cardinality;

    @Column(name = "source_table_id", nullable = false, updatable = false)
    private UUID sourceTableId;

    @Column(name = "target_table_id", nullable = false, updatable = false)
    private UUID targetTableId;

    @Column(name = "source_alias", length = 40)
    private String sourceAlias;

    @Column(name = "target_alias", length = 40)
    private String targetAlias;

    @Column(name = "join_type", length = 20)
    private String joinType;

    @Column(name = "constraint_name", length = 63)
    private String constraintName;

    @Column(name = "on_delete", length = 20)
    private String onDelete;

    @Column(name = "on_update", length = 20)
    private String onUpdate;

    @Column(name = "is_deferrable", nullable = false)
    private boolean deferrable;

    @Column(name = "description")
    private String description;

    protected Relationship() {
        // JPA
    }

    public Relationship(UUID id, UUID diagramId, String kind, String name, String cardinality,
                        UUID sourceTableId, UUID targetTableId, String sourceAlias,
                        String targetAlias, String joinType, String constraintName,
                        String onDelete, String onUpdate, boolean deferrable, String description) {
        this.id = id;
        this.diagramId = diagramId;
        this.kind = kind;
        this.name = name;
        this.cardinality = cardinality;
        this.sourceTableId = sourceTableId;
        this.targetTableId = targetTableId;
        this.sourceAlias = sourceAlias;
        this.targetAlias = targetAlias;
        this.joinType = joinType;
        this.constraintName = constraintName;
        this.onDelete = onDelete;
        this.onUpdate = onUpdate;
        this.deferrable = deferrable;
        this.description = description;
    }

    public UUID getId() {
        return id;
    }

    public UUID getDiagramId() {
        return diagramId;
    }

    public String getKind() {
        return kind;
    }

    public String getName() {
        return name;
    }

    public String getCardinality() {
        return cardinality;
    }

    public UUID getSourceTableId() {
        return sourceTableId;
    }

    public UUID getTargetTableId() {
        return targetTableId;
    }

    public String getSourceAlias() {
        return sourceAlias;
    }

    public String getTargetAlias() {
        return targetAlias;
    }

    public String getJoinType() {
        return joinType;
    }

    public String getConstraintName() {
        return constraintName;
    }

    public String getOnDelete() {
        return onDelete;
    }

    public String getOnUpdate() {
        return onUpdate;
    }

    public boolean isDeferrable() {
        return deferrable;
    }

    public String getDescription() {
        return description;
    }
}
