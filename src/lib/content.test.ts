import { describe, expect, it } from "vitest";
import { buildTree, findTopic, searchNotes, slugify, type Note } from "./content.ts";
import { parseNote } from "../../scripts/read-notes.ts";

const note = (id: string, topicPath: string[], title: string, body = ""): Note => ({
  id,
  topicPath,
  title,
  publish: false,
  body,
});

describe("parseNote", () => {
  it("reads frontmatter and folder topics", () => {
    const n = parseNote("Gen AI/Prompting/basics.md", '---\ntitle: "Prompt Basics"\npublish: true\n---\n# Hi\n');
    expect(n).toMatchObject({
      id: "gen-ai/prompting/basics",
      topicPath: ["Gen AI", "Prompting"],
      title: "Prompt Basics",
      publish: true,
      body: "# Hi\n",
    });
  });

  it("defaults to private and uses the file name as title", () => {
    const n = parseNote("Pandas/sort.md", "Body only");
    expect(n.publish).toBe(false);
    expect(n.title).toBe("sort");
  });

  it("without a title, uses a first-line heading before the file name", () => {
    expect(parseNote("a/lesson-x.md", "\n# **LangGraph** notes\n\nBody").title).toBe("LangGraph notes");
    expect(parseNote("a/lesson-x.md", "Intro\n# Later heading").title).toBe("lesson-x");
    expect(parseNote("a/lesson-x.md", "### Small heading").title).toBe("lesson-x");
  });

  it("treats only a literal true as public", () => {
    expect(parseNote("a.md", "---\npublish: yes please\n---\n").publish).toBe(false);
  });
});

describe("topics and search", () => {
  const notes = [
    note("pandas/sort", ["Pandas"], "Sort", "sort_values orders rows"),
    note("gen-ai/rag", ["Gen AI"], "RAG", "retrieval then generation"),
    note("gen-ai/prompting/basics", ["Gen AI", "Prompting"], "Basics", "be specific"),
  ];

  it("builds nested topics", () => {
    const root = buildTree(notes);
    expect(root.children.map((c) => c.name)).toEqual(["Gen AI", "Pandas"]);
    expect(findTopic(root, "gen-ai/prompting")?.notes[0].title).toBe("Basics");
  });

  it("finds notes containing every term", () => {
    expect(searchNotes(notes, "retrieval generation").map((h) => h.note.id)).toEqual(["gen-ai/rag"]);
    expect(searchNotes(notes, "retrieval pandas")).toEqual([]);
  });

  it("slugifies", () => {
    expect(slugify("CI/CD & Docker!")).toBe("ci-cd-docker");
  });
});
