-- Which projects (see src/projects.ts) each commit touched.
CREATE TABLE commit_projects (
  sha     TEXT NOT NULL REFERENCES commits (sha),
  project TEXT NOT NULL,
  PRIMARY KEY (sha, project)
);
CREATE INDEX commit_projects_project ON commit_projects (project);
