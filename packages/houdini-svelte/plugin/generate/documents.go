package generate

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"

	"github.com/spf13/afero"

	"code.houdinigraphql.com/packages/houdini-svelte/plugin/config"
	"code.houdinigraphql.com/plugins"
	"code.houdinigraphql.com/plugins/graphql"
)

// Document is a visible graphql document of the project
type Document struct {
	Name string
	Kind string
	// Paginated is true when the document has a list marked with @paginate
	Paginated bool
}

// HasDocument reports whether a document of this kind becomes a callable document.
func HasDocument(kind string) bool {
	return kind == "query" || kind == "fragment" || kind == "mutation" || kind == "subscription"
}

// ListDocuments returns the visible documents of the project, ordered by name
func ListDocuments(
	ctx context.Context,
	db plugins.DatabasePool[config.PluginConfig],
) ([]Document, error) {
	conn, err := db.Take(ctx)
	if err != nil {
		return nil, err
	}
	defer db.Put(conn)

	stmt, err := conn.Prepare(`
		SELECT
			d.name,
			d.kind,
			EXISTS (
				SELECT 1 FROM discovered_lists dl
				WHERE dl.document = d.id AND dl.paginate IS NOT NULL
			) AS paginated
		FROM documents d
		WHERE d.visible = 1
		ORDER BY d.name ASC
	`)
	if err != nil {
		return nil, err
	}
	defer stmt.Finalize()

	var docs []Document
	err = db.StepStatement(ctx, stmt, func() {
		docs = append(docs, Document{
			Name:      stmt.ColumnText(0),
			Kind:      stmt.ColumnText(1),
			Paginated: stmt.ColumnBool(2),
		})
	})
	if err != nil {
		return nil, err
	}
	return docs, nil
}

// GenerateDocuments writes one module per operation and fragment that exports
// the callable document, its type and a namespace with the related types, all under
// the document's name. Only used when the plugin's api is "documents".
func GenerateDocuments(
	ctx context.Context,
	db plugins.DatabasePool[config.PluginConfig],
	fs afero.Fs,
) ([]string, error) {
	projectConfig, err := db.ProjectConfig(ctx)
	if err != nil {
		return nil, err
	}

	docs, err := ListDocuments(ctx, db)
	if err != nil {
		return nil, err
	}

	documentsDir := filepath.Join(projectConfig.PluginDirectory("houdini-svelte"), "documents")
	if err := fs.MkdirAll(documentsDir, 0755); err != nil {
		return nil, fmt.Errorf("failed to create documents directory: %w", err)
	}

	var generated []string
	var index strings.Builder
	for _, doc := range docs {
		if !HasDocument(doc.Kind) {
			continue
		}

		content := documentModule(doc)
		path := filepath.Join(documentsDir, doc.Name+".ts")
		changed, err := writeIfChanged(fs, path, content)
		if err != nil {
			return nil, err
		}
		if changed {
			generated = append(generated, path)
		}

		fmt.Fprintf(&index, "export { %s } from './%s.js'\n", doc.Name, doc.Name)
	}

	indexPath := filepath.Join(documentsDir, "index.ts")
	changed, err := writeIfChanged(fs, indexPath, index.String())
	if err != nil {
		return nil, err
	}
	if changed {
		generated = append(generated, indexPath)
	}

	return generated, nil
}

func documentModule(doc Document) string {
	name := doc.Name

	var factory, typeArgs, args, extraImport, namespace string
	args = "artifact"
	switch doc.Kind {
	case "query", "subscription":
		factory = "queryDocument"
		if doc.Kind == "subscription" {
			factory = "subscriptionDocument"
		} else if doc.Paginated {
			factory = "paginatedQueryDocument"
		}
		typeArgs = fmt.Sprintf("%s$result, %s$input", name, name)
		namespace = fmt.Sprintf(`	type Data = %s$result
	type Variables = %s$input`, name, name)
	case "fragment":
		factory = "fragmentDocument"
		typeArgs = fmt.Sprintf("%s$data, _Type", name)
		if doc.Paginated {
			// a paginated fragment loads its pages through a generated query
			factory = "paginatedFragmentDocument"
			args = "artifact, paginationArtifact"
			extraImport = fmt.Sprintf(
				"\nimport paginationArtifact from '$houdini/artifacts/%s.js'",
				graphql.FragmentPaginationQueryName(name),
			)
		}
		namespace = fmt.Sprintf(`	type Data = %s$data
	type Ref = _Type
	type Variables = %s$input`, name, name)
	case "mutation":
		factory = "mutationDocument"
		typeArgs = fmt.Sprintf("%s$result, %s$input, %s$optimistic", name, name, name)
		namespace = fmt.Sprintf(`	type Data = %s$result
	type Variables = %s$input
	type Optimistic = %s$optimistic`, name, name, name)
	}

	var types []string
	switch doc.Kind {
	case "fragment":
		types = []string{name + "$data", name + "$input"}
	case "mutation":
		types = []string{name + "$result", name + "$input", name + "$optimistic"}
	default:
		types = []string{name + "$result", name + "$input"}
	}

	return fmt.Sprintf(`import artifact from '$houdini/artifacts/%[1]s.js'%[6]s
import type { %[1]s as _Type, %[2]s } from '$houdini/artifacts/%[1]s.js'
import { %[3]s } from '$houdini/plugins/houdini-svelte/runtime/documents/index.js'

export const %[1]s = %[3]s<%[4]s>(%[7]s)

export type %[1]s = _Type

export declare namespace %[1]s {
%[5]s
}
`, name, strings.Join(types, ", "), factory, typeArgs, namespace, extraImport, args)
}

func writeIfChanged(fs afero.Fs, path string, content string) (bool, error) {
	if existing, err := afero.ReadFile(fs, path); err == nil && string(existing) == content {
		return false, nil
	}
	if err := afero.WriteFile(fs, path, []byte(content), 0644); err != nil {
		return false, err
	}
	return true, nil
}
