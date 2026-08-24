// PostgreSQL integration fixtures reset shared identity tables. Only the files
// matched by sharedPostgresFixtureInclude mutate those rows, so only they must
// run serially; every other file stays parallel even against a real database.
export const sharedPostgresFixtureInclude = [
  "src/database/*.postgres.test.ts",
] as const;

const unitProjectExclude = [
  "**/node_modules/**",
  "**/dist/**",
  ...sharedPostgresFixtureInclude,
];

type IntegrationVitestProject = {
  test: {
    name: string;
    include?: string[];
    exclude?: string[];
    fileParallelism?: boolean;
  };
};

// Vitest project definitions for services/integration. The "shared-postgres"
// project serializes the fixture files that TRUNCATE overlapping identity
// tables; the "unit" project runs everything else in parallel.
export const integrationVitestProjects: IntegrationVitestProject[] = [
  {
    test: {
      name: "shared-postgres",
      include: [...sharedPostgresFixtureInclude],
      fileParallelism: false,
    },
  },
  {
    test: {
      name: "unit",
      exclude: unitProjectExclude,
    },
  },
];
