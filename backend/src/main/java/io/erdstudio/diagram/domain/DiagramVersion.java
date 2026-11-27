package io.erdstudio.diagram.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** Immutable snapshot written on every accepted document revision. */
@Entity
@Table(name = "diagram_version")
public class DiagramVersion {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "diagram_id", nullable = false, updatable = false)
    private UUID diagramId;

    @Column(name = "revision", nullable = false)
    private long revision;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "semantic_snapshot", nullable = false, columnDefinition = "jsonb")
    private String semanticSnapshot;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "canvas_state", nullable = false, columnDefinition = "jsonb")
    private String canvasState;

    @Column(name = "change_summary")
    private String changeSummary;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "created_by")
    private UUID createdBy;

    protected DiagramVersion() {
        // JPA
    }

    public DiagramVersion(UUID diagramId, long revision, String semanticSnapshot,
                          String canvasState, String changeSummary, Instant createdAt,
                          UUID createdBy) {
        this.diagramId = diagramId;
        this.revision = revision;
        this.semanticSnapshot = semanticSnapshot;
        this.canvasState = canvasState;
        this.changeSummary = changeSummary;
        this.createdAt = createdAt;
        this.createdBy = createdBy;
    }

    public UUID getId() {
        return id;
    }

    public long getRevision() {
        return revision;
    }
}
