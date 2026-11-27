package io.erdstudio.architecture;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import jakarta.persistence.Entity;
import org.junit.jupiter.api.Test;
import org.springframework.web.bind.annotation.RestController;

/** Enforces the clean-architecture dependency rule between vertical slices. */
class ArchitectureTest {

    private static final JavaClasses CLASSES = new ClassFileImporter()
            .withImportOption(new ImportOption.DoNotIncludeTests())
            .importPackages("io.erdstudio");

    @Test
    void domainMustNotDependOnOuterLayers() {
        noClasses()
                .that().resideInAPackage("..domain..")
                .should().dependOnClassesThat().resideInAnyPackage("..web..", "..infrastructure..")
                .check(CLASSES);
    }

    @Test
    void applicationMustNotDependOnWebOrInfrastructure() {
        noClasses()
                .that().resideInAPackage("..application..")
                .should().dependOnClassesThat().resideInAnyPackage("..web..", "..infrastructure..")
                .check(CLASSES);
    }

    @Test
    void controllersMustLiveInWebPackages() {
        classes()
                .that().areAnnotatedWith(RestController.class)
                .should().resideInAPackage("..web..")
                .check(CLASSES);
    }

    @Test
    void entitiesMustLiveInDomainPackages() {
        classes()
                .that().areAnnotatedWith(Entity.class)
                .should().resideInAPackage("..domain..")
                .check(CLASSES);
    }
}
