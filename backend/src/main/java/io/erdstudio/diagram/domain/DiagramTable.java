package io.erdstudio.diagram.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

/** A table box placed on a diagram canvas. Identifiers are supplied by the client. */
@Entity
@Table(name = "diagram_table")
public class DiagramTable {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "diagram_id", nullable = false, updatable = false)
    private UUID diagramId;

    @Column(name = "name", nullable = false, length = 63)
    private String name;

    @Column(name = "description")
    private String description;

    @Column(name = "pos_x", nullable = false)
    private double posX;

    @Column(name = "pos_y", nullable = false)
    private double posY;

    @Column(name = "width", nullable = false)
    private int width;

    @Column(name = "height")
    private Integer height;

    @Column(name = "fill_color", length = 20)
    private String fillColor;

    protected DiagramTable() {
        // JPA
    }

    public DiagramTable(UUID id, UUID diagramId, String name, String description,
                        double posX, double posY, int width, Integer height, String fillColor) {
        this.id = id;
        this.diagramId = diagramId;
        this.name = name;
        this.description = description;
        this.posX = posX;
        this.posY = posY;
        this.width = width;
        this.height = height;
        this.fillColor = fillColor;
    }

    public UUID getId() {
        return id;
    }

    public UUID getDiagramId() {
        return diagramId;
    }

    public String getName() {
        return name;
    }

    public String getDescription() {
        return description;
    }

    public double getPosX() {
        return posX;
    }

    public double getPosY() {
        return posY;
    }

    public int getWidth() {
        return width;
    }

    public Integer getHeight() {
        return height;
    }

    public String getFillColor() {
        return fillColor;
    }
}
