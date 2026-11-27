package io.erdstudio.diagram;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.erdstudio.AbstractIntegrationTest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.TestRestTemplate;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureTestRestTemplate;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureTestRestTemplate
class DiagramIntegrationTest extends AbstractIntegrationTest {

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void createProjectAndDiagramReturnsEmptyRevisionOneDocument() throws Exception {
        Fixture fixture = fixture();

        JsonNode document = request("/api/v1/diagrams/" + fixture.diagramId(),
                HttpMethod.GET, null, fixture.token(), HttpStatus.OK).at("/data");

        assertEquals(fixture.diagramId().toString(), document.at("/id").asText());
        assertEquals(fixture.projectId().toString(), document.at("/projectId").asText());
        assertEquals(1L, document.at("/revision").asLong());
        assertEquals("POSTGRESQL", document.at("/databaseType").asText());
        assertTrue(document.at("/tables").isEmpty());
        assertTrue(document.at("/relationships").isEmpty());
        assertEquals(0.0, document.at("/canvas/viewport/x").asDouble());
        assertEquals(0.0, document.at("/canvas/viewport/y").asDouble());
        assertEquals(1.0, document.at("/canvas/viewport/zoom").asDouble());
        assertTrue(document.at("/canvas/selection").isEmpty());
    }

    @Test
    void putDocumentPersistsSemanticsAndVersionSnapshot() throws Exception {
        Fixture fixture = fixture();
        PreparedDocument prepared = fullDocument(1L, false);

        JsonNode replaced = request("/api/v1/diagrams/" + fixture.diagramId(), HttpMethod.PUT,
                prepared.payload(), fixture.token(), HttpStatus.OK).at("/data");
        assertEquals(2L, replaced.at("/revision").asLong());

        JsonNode document = request("/api/v1/diagrams/" + fixture.diagramId(),
                HttpMethod.GET, null, fixture.token(), HttpStatus.OK).at("/data");
        assertEquals(2L, document.at("/revision").asLong());
        assertEquals(12.5, document.at("/canvas/viewport/x").asDouble());
        assertEquals(-3.0, document.at("/canvas/viewport/y").asDouble());
        assertEquals(1.75, document.at("/canvas/viewport/zoom").asDouble());
        assertEquals(prepared.usersTable().toString(),
                document.at("/canvas/selection/0").asText());
        assertEquals(2, document.at("/tables").size());

        JsonNode users = tableById(document, prepared.usersTable());
        assertEquals("users", users.at("/name").asText());
        assertEquals(100.0, users.at("/x").asDouble());
        assertEquals(200.0, users.at("/y").asDouble());
        assertEquals(260, users.at("/width").asInt());
        assertEquals(180, users.at("/height").asInt());
        assertEquals("#ffffff", users.at("/fillColor").asText());
        assertEquals(2, users.at("/columns").size());
        JsonNode email = columnById(users, prepared.usersEmail());
        assertEquals("VARCHAR", email.at("/dataType").asText());
        assertEquals(1, email.at("/ordinal").asInt());
        assertTrue(email.at("/unique").asBoolean());

        JsonNode orders = tableById(document, prepared.ordersTable());
        assertEquals("orders", orders.at("/name").asText());
        assertEquals(-50.0, orders.at("/x").asDouble());
        assertEquals(40.0, orders.at("/y").asDouble());
        assertEquals(300, orders.at("/width").asInt());

        assertEquals(2, document.at("/relationships").size());
        JsonNode database = relationshipById(document, prepared.databaseRelationship());
        assertEquals("DATABASE", database.at("/kind").asText());
        assertEquals("ONE_TO_MANY", database.at("/cardinality").asText());
        assertEquals("fk_orders_user", database.at("/constraintName").asText());
        assertEquals("CASCADE", database.at("/onDelete").asText());
        assertTrue(database.at("/joinType").isNull());
        assertEquals(prepared.usersColumn().toString(),
                database.at("/sourceColumnId").asText());

        JsonNode application = relationshipById(document, prepared.applicationRelationship());
        assertEquals("APPLICATION", application.at("/kind").asText());
        assertEquals("INNER", application.at("/joinType").asText());
        assertTrue(application.at("/constraintName").isNull());
        assertEquals(prepared.usersColumn().toString(),
                application.at("/targetColumnId").asText());

        Integer versions = jdbcTemplate.queryForObject(
                "select count(*) from diagram_version where diagram_id = ? and revision = ?",
                Integer.class, fixture.diagramId(), 2L);
        assertEquals(1, versions);
        String snapshot = jdbcTemplate.queryForObject(
                "select semantic_snapshot::text from diagram_version "
                        + "where diagram_id = ? and revision = 2",
                String.class, fixture.diagramId());
        assertNotNull(snapshot);
        assertTrue(snapshot.contains("users"));
        assertTrue(snapshot.contains("APPLICATION"));
    }

    @Test
    void canvasExtrasRoundTripThroughPutAndGet() throws Exception {
        Fixture fixture = fixture();
        PreparedDocument prepared = fullDocument(1L, false);

        request("/api/v1/diagrams/" + fixture.diagramId(), HttpMethod.PUT,
                prepared.payload(), fixture.token(), HttpStatus.OK);

        JsonNode canvas = request("/api/v1/diagrams/" + fixture.diagramId(),
                HttpMethod.GET, null, fixture.token(), HttpStatus.OK).at("/data/canvas");
        assertEquals("# users.id < orders.user_id", canvas.at("/dslText").asText());
        assertEquals("signature-1", canvas.at("/dslSignature").asText());
        assertEquals("USER-SERVICE DB", canvas.at("/services/0/name").asText());
        assertEquals("#60a5fa", canvas.at("/services/0/color").asText());
        assertEquals("TYPE_MISMATCH", canvas.at("/diagnostics/0/code").asText());
        assertEquals(7, canvas.at("/sourceMap/tables/11111111-1111-4111-8111-111111111111/line").asInt());
        assertEquals("people", canvas.at("/tableMeta/" + prepared.usersTable() + "/icon").asText());
        assertEquals("Architecture note", canvas.at("/annotations/0/text").asText());
    }

    @Test
    void staleRevisionIsRejectedWithoutMutation() throws Exception {
        Fixture fixture = fixture();
        PreparedDocument first = fullDocument(1L, false);
        request("/api/v1/diagrams/" + fixture.diagramId(), HttpMethod.PUT,
                first.payload(), fixture.token(), HttpStatus.OK);

        JsonNode error = request("/api/v1/diagrams/" + fixture.diagramId(), HttpMethod.PUT,
                fullDocument(1L, false).payload(), fixture.token(), HttpStatus.CONFLICT);
        assertError(error, "STALE_REVISION");

        JsonNode current = request("/api/v1/diagrams/" + fixture.diagramId(),
                HttpMethod.GET, null, fixture.token(), HttpStatus.OK);
        assertEquals(2L, current.at("/data/revision").asLong());
    }

    @Test
    void applicationRelationshipWithForeignKeyOptionsIsRejected() throws Exception {
        Fixture fixture = fixture();

        JsonNode error = request("/api/v1/diagrams/" + fixture.diagramId(), HttpMethod.PUT,
                fullDocument(1L, true).payload(), fixture.token(), HttpStatus.BAD_REQUEST);
        assertError(error, "INVALID_DIAGRAM_DOCUMENT");
        assertTrue(error.at("/error/message").asText().contains("APPLICATION"));

        JsonNode current = request("/api/v1/diagrams/" + fixture.diagramId(),
                HttpMethod.GET, null, fixture.token(), HttpStatus.OK);
        assertEquals(1L, current.at("/data/revision").asLong());
        assertTrue(current.at("/data/tables").isEmpty());
    }

    @Test
    void duplicateDatabaseConnectionIsRejectedEvenWhenDrawnBackwards() throws Exception {
        Fixture fixture = fixture();
        UUID usersTable = UUID.randomUUID();
        UUID ordersTable = UUID.randomUUID();
        UUID usersColumn = UUID.randomUUID();
        UUID ordersColumn = UUID.randomUUID();
        List<Map<String, Object>> tables = List.of(
                table(usersTable, "users", 0, 0, 260, null, null,
                        List.of(column(usersColumn, "id", "UUID", 0, true, false, false, false))),
                table(ordersTable, "orders", 400, 0, 260, null, null,
                        List.of(column(ordersColumn, "user_id", "UUID", 0, false, false, false,
                                false))));
        List<Map<String, Object>> relationships = List.of(
                relationship(UUID.randomUUID(), "DATABASE", "users_orders", "ONE_TO_MANY",
                        usersTable, usersColumn, ordersTable, ordersColumn,
                        null, "fk_orders_user", "CASCADE"),
                relationship(UUID.randomUUID(), "DATABASE", "users_orders_reverse", "ONE_TO_MANY",
                        ordersTable, ordersColumn, usersTable, usersColumn,
                        null, null, null));

        JsonNode error = request("/api/v1/diagrams/" + fixture.diagramId(), HttpMethod.PUT,
                document(1L, new Viewport(0, 0, 1), List.of(), tables, relationships),
                fixture.token(), HttpStatus.BAD_REQUEST);
        assertError(error, "INVALID_DIAGRAM_DOCUMENT");
        assertTrue(error.at("/error/message").asText().contains("Duplicate relationship connection"));

        JsonNode current = request("/api/v1/diagrams/" + fixture.diagramId(),
                HttpMethod.GET, null, fixture.token(), HttpStatus.OK);
        assertEquals(1L, current.at("/data/revision").asLong());
        assertTrue(current.at("/data/tables").isEmpty());
    }

    @Test
    void anotherUserCannotAccessTheDiagramOrProject() throws Exception {
        Fixture fixture = fixture();
        String otherToken = registerUser();

        JsonNode byId = request("/api/v1/diagrams/" + fixture.diagramId(),
                HttpMethod.GET, null, otherToken, HttpStatus.NOT_FOUND);
        assertError(byId, "NOT_FOUND");

        JsonNode listing = request("/api/v1/projects/" + fixture.projectId() + "/diagrams",
                HttpMethod.GET, null, otherToken, HttpStatus.NOT_FOUND);
        assertError(listing, "NOT_FOUND");

        JsonNode patch = request("/api/v1/projects/" + fixture.projectId(), HttpMethod.PATCH,
                Map.of("name", "hijacked"), otherToken, HttpStatus.NOT_FOUND);
        assertError(patch, "NOT_FOUND");

        JsonNode deletion = request("/api/v1/diagrams/" + fixture.diagramId(),
                HttpMethod.DELETE, null, otherToken, HttpStatus.NOT_FOUND);
        assertError(deletion, "NOT_FOUND");
    }

    @Test
    void deleteDiagramThenProjectRemovesBoth() throws Exception {
        Fixture fixture = fixture();

        JsonNode deletedDiagram = request("/api/v1/diagrams/" + fixture.diagramId(),
                HttpMethod.DELETE, null, fixture.token(), HttpStatus.OK);
        assertTrue(deletedDiagram.at("/data").isNull());

        JsonNode deletedProject = request("/api/v1/projects/" + fixture.projectId(),
                HttpMethod.DELETE, null, fixture.token(), HttpStatus.OK);
        assertTrue(deletedProject.at("/data").isNull());

        JsonNode missing = request("/api/v1/diagrams/" + fixture.diagramId(),
                HttpMethod.GET, null, fixture.token(), HttpStatus.NOT_FOUND);
        assertError(missing, "NOT_FOUND");

        JsonNode projects = request("/api/v1/projects", HttpMethod.GET,
                null, fixture.token(), HttpStatus.OK);
        assertEquals(0, projects.at("/data").size());
    }

    private Fixture fixture() throws Exception {
        String token = registerUser();
        JsonNode createdProject = request("/api/v1/projects", HttpMethod.POST,
                Map.of("name", "Test project", "description", "Project description"),
                token, HttpStatus.CREATED).at("/data");
        assertFalse(createdProject.at("/createdAt").isNull());
        assertFalse(createdProject.at("/updatedAt").isNull());
        UUID projectId = UUID.fromString(createdProject.at("/id").asText());
        UUID diagramId = UUID.fromString(request(
                "/api/v1/projects/" + projectId + "/diagrams", HttpMethod.POST,
                Map.of("name", "Main diagram", "description", "Diagram description",
                        "databaseType", "postgresql"),
                token, HttpStatus.CREATED).at("/data/id").asText());
        return new Fixture(token, projectId, diagramId);
    }

    private String registerUser() throws Exception {
        String email = "diagram-user-" + UUID.randomUUID() + "@example.com";
        JsonNode response = request("/api/v1/auth/register", HttpMethod.POST,
                Map.of("email", email, "password", "SecurePass123!",
                        "displayName", "Diagram User"),
                null, HttpStatus.CREATED);
        String token = response.at("/data/accessToken").asText();
        assertFalse(token.isBlank());
        return token;
    }

    private JsonNode request(String path, HttpMethod method, Object body, String token,
                             HttpStatus expectedStatus) throws Exception {
        HttpHeaders headers = new HttpHeaders();
        if (token != null) {
            headers.setBearerAuth(token);
        }
        HttpEntity<Object> entity = body == null
                ? new HttpEntity<>(headers) : new HttpEntity<>(body, headers);
        var response = restTemplate.exchange(path, method, entity, String.class);
        assertEquals(expectedStatus, response.getStatusCode(), response.getBody());
        return response.getBody() == null
                ? objectMapper.createObjectNode() : objectMapper.readTree(response.getBody());
    }

    private PreparedDocument fullDocument(long revision, boolean applicationWithConstraint) {
        UUID usersTable = UUID.randomUUID();
        UUID ordersTable = UUID.randomUUID();
        UUID usersColumn = UUID.randomUUID();
        UUID usersEmail = UUID.randomUUID();
        UUID ordersColumn = UUID.randomUUID();
        UUID ordersUserColumn = UUID.randomUUID();
        UUID databaseRelationship = UUID.randomUUID();
        UUID applicationRelationship = UUID.randomUUID();

        List<Map<String, Object>> tables = List.of(
                table(usersTable, "users", 100.0, 200.0, 260, 180, "#ffffff", List.of(
                        column(usersColumn, "id", "UUID", 0, true, false, false, false),
                        column(usersEmail, "email", "VARCHAR", 1, false, true, true, false))),
                table(ordersTable, "orders", -50.0, 40.0, 300, null, null, List.of(
                        column(ordersColumn, "id", "UUID", 0, true, false, false, false),
                        column(ordersUserColumn, "user_id", "UUID", 1, false, false, false,
                                false))));

        List<Map<String, Object>> relationships = new ArrayList<>();
        relationships.add(relationship(databaseRelationship, "DATABASE", "users_orders",
                "ONE_TO_MANY", usersTable, usersColumn, ordersTable, ordersUserColumn,
                null, "fk_orders_user", "CASCADE"));
        relationships.add(relationship(applicationRelationship, "APPLICATION", "app_link",
                "ONE_TO_ONE", ordersTable, ordersColumn, usersTable, usersColumn,
                "INNER", applicationWithConstraint ? "app_fk" : null, null));

        Map<String, Object> document = document(revision,
                new Viewport(12.5, -3.0, 1.75), List.of(usersTable.toString()),
                tables, relationships);
        @SuppressWarnings("unchecked")
        Map<String, Object> canvas = (Map<String, Object>) document.get("canvas");
        Map<String, Object> tableMeta = new LinkedHashMap<>();
        tableMeta.put("serviceId", null);
        tableMeta.put("icon", "people");
        tableMeta.put("color", "#60a5fa");
        tableMeta.put("collapsed", false);
        tableMeta.put("metadata", Map.of("color", "#60a5fa"));
        tableMeta.put("comment", "users table");
        canvas.put("tableMeta", Map.of(usersTable.toString(), tableMeta));
        return new PreparedDocument(document, usersTable, ordersTable, usersColumn,
                usersEmail, databaseRelationship, applicationRelationship);
    }

    private Map<String, Object> document(long revision, Viewport viewport,
                                         List<String> selection,
                                         List<Map<String, Object>> tables,
                                         List<Map<String, Object>> relationships) {
        Map<String, Object> canvas = new LinkedHashMap<>();
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("x", viewport.x());
        view.put("y", viewport.y());
        view.put("zoom", viewport.zoom());
        canvas.put("viewport", view);
        canvas.put("selection", selection);
        canvas.put("dslText", "# users.id < orders.user_id");
        canvas.put("dslSignature", "signature-1");
        Map<String, Object> service = new LinkedHashMap<>();
        service.put("id", "22222222-2222-4222-8222-222222222222");
        service.put("name", "USER-SERVICE DB");
        service.put("color", "#60a5fa");
        service.put("icon", "person");
        service.put("x", 40);
        service.put("y", 60);
        service.put("width", 900);
        service.put("height", 500);
        service.put("collapsed", false);
        service.put("metadata", Map.of("owner", "platform"));
        service.put("tableIds", List.of());
        canvas.put("services", List.of(service));
        canvas.put("sourceMap", Map.of("tables", Map.of(
                "11111111-1111-4111-8111-111111111111", Map.of("line", 7, "column", 3))));
        canvas.put("diagnostics", List.of(Map.of(
                "severity", "warning",
                "code", "TYPE_MISMATCH",
                "message", "Preserved warning",
                "line", 9,
                "column", 1)));
        canvas.put("annotations", List.of(Map.of(
                "id", UUID.randomUUID().toString(),
                "text", "Architecture note",
                "x", 25.0,
                "y", 35.0)));

        Map<String, Object> document = new LinkedHashMap<>();
        document.put("name", "Updated diagram");
        document.put("description", "  Updated description  ");
        document.put("databaseType", "mysql");
        document.put("revision", revision);
        document.put("canvas", canvas);
        document.put("tables", tables);
        document.put("relationships", relationships);
        return document;
    }

    private Map<String, Object> table(UUID id, String name, double x, double y, int width,
                                      Integer height, String fillColor,
                                      List<Map<String, Object>> columns) {
        Map<String, Object> table = new LinkedHashMap<>();
        table.put("id", id.toString());
        table.put("name", name);
        table.put("description", "Table " + name);
        table.put("x", x);
        table.put("y", y);
        table.put("width", width);
        table.put("height", height);
        table.put("fillColor", fillColor);
        table.put("columns", columns);
        return table;
    }

    private Map<String, Object> column(UUID id, String name, String dataType, int ordinal,
                                       boolean primaryKey, boolean nullable, boolean unique,
                                       boolean identity) {
        Map<String, Object> column = new LinkedHashMap<>();
        column.put("id", id.toString());
        column.put("name", name);
        column.put("dataType", dataType);
        column.put("typeArgs", Map.of("length", 255));
        column.put("ordinal", ordinal);
        column.put("primaryKey", primaryKey);
        column.put("nullable", nullable);
        column.put("unique", unique);
        column.put("identity", identity);
        column.put("defaultValue", null);
        column.put("comment", null);
        return column;
    }

    private Map<String, Object> relationship(UUID id, String kind, String name,
                                             String cardinality, UUID sourceTable,
                                             UUID sourceColumn, UUID targetTable,
                                             UUID targetColumn, String joinType,
                                             String constraintName, String onDelete) {
        Map<String, Object> relationship = new LinkedHashMap<>();
        relationship.put("id", id.toString());
        relationship.put("kind", kind);
        relationship.put("name", name);
        relationship.put("cardinality", cardinality);
        relationship.put("sourceTableId", sourceTable.toString());
        relationship.put("sourceColumnId", sourceColumn.toString());
        relationship.put("targetTableId", targetTable.toString());
        relationship.put("targetColumnId", targetColumn.toString());
        relationship.put("sourceAlias", null);
        relationship.put("targetAlias", null);
        relationship.put("joinType", joinType);
        relationship.put("constraintName", constraintName);
        relationship.put("onDelete", onDelete);
        relationship.put("onUpdate", null);
        relationship.put("deferrable", false);
        relationship.put("description", "  Link description  ");
        return relationship;
    }

    private static JsonNode tableById(JsonNode document, UUID id) {
        for (JsonNode table : document.at("/tables")) {
            if (id.toString().equals(table.at("/id").asText())) {
                return table;
            }
        }
        throw new AssertionError("Table not returned: " + id);
    }

    private static JsonNode columnById(JsonNode table, UUID id) {
        for (JsonNode column : table.at("/columns")) {
            if (id.toString().equals(column.at("/id").asText())) {
                return column;
            }
        }
        throw new AssertionError("Column not returned: " + id);
    }

    private static JsonNode relationshipById(JsonNode document, UUID id) {
        for (JsonNode relationship : document.at("/relationships")) {
            if (id.toString().equals(relationship.at("/id").asText())) {
                return relationship;
            }
        }
        throw new AssertionError("Relationship not returned: " + id);
    }

    private static void assertError(JsonNode response, String code) {
        assertFalse(response.at("/success").asBoolean());
        assertEquals(code, response.at("/error/code").asText());
    }

    private record Fixture(String token, UUID projectId, UUID diagramId) {
    }

    private record Viewport(double x, double y, double zoom) {
    }

    private record PreparedDocument(
            Map<String, Object> payload,
            UUID usersTable,
            UUID ordersTable,
            UUID usersColumn,
            UUID usersEmail,
            UUID databaseRelationship,
            UUID applicationRelationship) {
    }
}
