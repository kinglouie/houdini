package config

import (
	"strings"

	"code.houdinigraphql.com/plugins"
)

type PluginFramework = string

const (
	PluginFrameworkSvelte = "svelte"
	PluginFrameworkKit    = "kit"
)

type StorePaginationType = string

const (
	StorePaginationTypeNone        = ""
	StorePaginationTypeCursor      = "cursor"
	StorePaginationTypeOffset      = "offset"
	StorePaginationTypeRefetchable = "refetchable"
)

// PluginAPI selects what a graphql document turns into
type PluginAPI = string

const (
	// PluginAPIStores turns documents into store classes (the default)
	PluginAPIStores = "stores"
	// PluginAPIDocuments turns documents into callable documents that return
	// awaitable resources, made for Svelte's async mode
	PluginAPIDocuments = "documents"
)

type PluginConfig struct {
	Framework    PluginFramework        `json:"framework"`
	API          PluginAPI              `json:"api"`
	ClientPath   string                 `json:"client"`
	CustomStores PluginConfigStorePaths `json:"customStores"`
	// Static removes the session infrastructure from the application
	Static bool `json:"static"`
}

// UsesDocuments reports whether graphql documents become callable documents
func (c PluginConfig) UsesDocuments() bool {
	return c.API == PluginAPIDocuments
}

type PluginConfigStorePaths struct {
	Query               string `json:"query"`
	Mutation            string `json:"mutation"`
	Fragment            string `json:"fragment"`
	Subscription        string `json:"subscription"`
	QueryCursor         string `json:"queryCursor"`
	QueryOffset         string `json:"queryOffset"`
	FragmentCursor      string `json:"fragmentCursor"`
	FragmentOffset      string `json:"fragmentOffset"`
	FragmentRefetchable string `json:"fragmentRefetchable"`
}

type Import struct {
	Name   string
	Module string
}

func (c PluginConfig) StoreBaseClassImport(
	documentType string,
	paginated StorePaginationType,
) (Import, error) {
	// the import specification is defined in the plugin config as <module>.<name>
	var importString string
	switch documentType {
	case "mutation":
		importString = c.CustomStores.Mutation
	case "subscription":
		importString = c.CustomStores.Subscription
	case "fragment":
		switch paginated {
		case StorePaginationTypeNone:
			importString = c.CustomStores.Fragment
		case StorePaginationTypeCursor:
			importString = c.CustomStores.FragmentCursor
		case StorePaginationTypeOffset:
			importString = c.CustomStores.FragmentOffset
		case StorePaginationTypeRefetchable:
			importString = c.CustomStores.FragmentRefetchable
		}
	case "query":
		switch paginated {
		case StorePaginationTypeNone:
			importString = c.CustomStores.Query
		case StorePaginationTypeCursor:
			importString = c.CustomStores.QueryCursor
		case StorePaginationTypeOffset:
			importString = c.CustomStores.QueryOffset
		}
	}

	parts := strings.Split(importString, "#")
	if len(parts) != 2 {
		return Import{}, plugins.Error{
			Message: "invalid store import specification: " + importString,
		}
	}

	return Import{
		Module: parts[0],
		Name:   parts[1],
	}, nil
}
