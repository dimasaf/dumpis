-- Revision zero only reserves the UUID for an incomplete upload. Never list these rows.
CREATE TABLE workspaces (
  id uuid PRIMARY KEY,
  owner text NOT NULL REFERENCES "user" ON DELETE CASCADE,
  name text,
  snapshot json,
  bytes integer NOT NULL DEFAULT 0,
  revision integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner, id),
  CHECK (revision >= 0 AND (revision = 0) = (snapshot IS NULL))
);

CREATE TABLE originals (
  owner text NOT NULL,
  workspace uuid NOT NULL,
  id uuid NOT NULL,
  mime text NOT NULL,
  width integer NOT NULL,
  height integer NOT NULL,
  bytes integer NOT NULL,
  digest bytea NOT NULL,
  content bytea NOT NULL,
  expires_at timestamptz DEFAULT now() + interval '24 hours',
  PRIMARY KEY (owner, workspace, id),
  FOREIGN KEY (owner, workspace) REFERENCES workspaces (owner, id) ON DELETE CASCADE,
  CHECK (bytes = octet_length(content))
);
CREATE INDEX original_expiry ON originals (expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE operations (
  owner text NOT NULL,
  id uuid NOT NULL,
  workspace uuid NOT NULL,
  revision integer NOT NULL,
  digest bytea NOT NULL,
  PRIMARY KEY (owner, id),
  FOREIGN KEY (owner, workspace) REFERENCES workspaces (owner, id) ON DELETE CASCADE
);
