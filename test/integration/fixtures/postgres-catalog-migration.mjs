export class CatalogFixture1700000000000 {
  /** Creates and populates the migrated table in the current test schema. */
  async up(queryRunner) {
    await queryRunner.query(
      'CREATE TABLE tpk_it_catalog_migrated (display_name varchar(40) NOT NULL)'
    );
    await queryRunner.query(
      'INSERT INTO tpk_it_catalog_migrated (display_name) VALUES ($1)',
      ['catalog migration']
    );
  }

  /** Removes the table created by the forward migration. */
  async down(queryRunner) {
    await queryRunner.query('DROP TABLE tpk_it_catalog_migrated');
  }
}
