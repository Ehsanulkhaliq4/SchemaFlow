package io.erdstudio.diagram.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.Generated;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.generator.EventType;
import org.hibernate.type.SqlTypes;

/** Diagram root with its optimistic revision and canvas state. */
@Entity
@Table(name = "diagram")
public class Diagram {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "project_id", nullable = false, updatable = false)
    private UUID projectId;

    @Column(name = "name", nullable = false, length = 150)
    private String name;

    @Column(name = "description")
    private String description;

    @Column(name = "database_type", nullable = false, length = 20)
    private String databaseType;

    @Column(name = "revision", nullable = false)
    private long revision;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "canvas_state", nullable = false, columnDefinition = "jsonb")
    private String canvasState;

    @Generated(event = EventType.INSERT)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Generated(event = {EventType.INSERT, EventType.UPDATE})
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "created_by")
    private UUID createdBy;

    @Column(name = "updated_by")
    private UUID updatedBy;

    protected Diagram() {
        // JPA
    }

    public Diagram(UUID projectId, String name, String description, String databaseType,
                   long revision, String canvasState, UUID actorId) {
        this.projectId = projectId;
        this.name = name;
        this.description = description;
        this.databaseType = databaseType;
        this.revision = revision;
        this.canvasState = canvasState;
        this.createdBy = actorId;
        this.updatedBy = actorId;
    }

    /** Applies a new document revision; the caller has already verified the expected revision. */
    public void replaceDocument(String name, String description, String databaseType,
                                String canvasState, UUID actorId) {
        this.name = name;
        this.description = description;
        this.databaseType = databaseType;
        this.canvasState = canvasState;
        this.revision = revision + 1;
        this.updatedBy = actorId;
    }

    public UUID getId() {
        return id;
    }

    public UUID getProjectId() {
        return projectId;
    }

    public String getName() {
        return name;
    }

    public String getDescription() {
        return description;
    }

    public String getDatabaseType() {
        return databaseType;
    }

    public long getRevision() {
        return revision;
    }

    public String getCanvasState() {
        return canvasState;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public UUID getUpdatedBy() {
        return updatedBy;
    }
}
