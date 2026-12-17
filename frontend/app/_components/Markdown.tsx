import { Box } from "@mui/material";
import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import { memo } from "react";
import remarkGfm from "remark-gfm";

const components: Components = {
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
  table: ({ node: _node, ...props }) => (
    <Box className="md-table-wrap" tabIndex={0}>
      <table {...props} />
    </Box>
  ),
};

interface Props {
  content: string;
}

function Markdown({ content }: Props) {
  return (
    <Box
      sx={(theme) => ({
        fontSize: "1rem",
        lineHeight: 1.7,
        overflowWrap: "anywhere",
        "& > :first-of-type": { mt: 0 },
        "& > :last-child": { mb: 0 },
        "& p": { my: 1.25 },
        "& h1, & h2, & h3, & h4, & h5, & h6": {
          mt: 2.5,
          mb: 1,
          lineHeight: 1.3,
          fontWeight: 600,
        },
        "& h1": { fontSize: "1.375rem" },
        "& h2": { fontSize: "1.25rem" },
        "& h3": { fontSize: "1.125rem" },
        "& h4, & h5, & h6": { fontSize: "1rem" },
        "& ul, & ol": { pl: 3, my: 1.25 },
        "& li": { my: 0.5 },
        "& li > p": { my: 0.5 },
        "& hr": {
          border: 0,
          borderTop: `1px solid ${theme.vars.palette.divider}`,
          my: 2.5,
        },
        "& blockquote": {
          m: 0,
          my: 1.5,
          pl: 2,
          py: 0.5,
          borderLeft: `3px solid ${theme.vars.palette.primary.main}`,
          color: "text.secondary",
          bgcolor: "action.hover",
          borderRadius: "0 8px 8px 0",
        },
        "& code": {
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
          fontSize: "0.875em",
          px: 0.5,
          py: 0.25,
          borderRadius: "4px",
          bgcolor: "action.selected",
        },
        "& pre": {
          p: 1.5,
          borderRadius: "8px",
          overflowX: "auto",
          bgcolor: "action.hover",
          "& code": { p: 0, bgcolor: "transparent" },
        },
        "& a": { color: "primary.main", textDecoration: "underline" },
        "& .md-table-wrap": {
          overflowX: "auto",
          my: 1.5,
          border: `1px solid ${theme.vars.palette.divider}`,
          borderRadius: "8px",
        },
        "& table": {
          width: "100%",
          borderCollapse: "collapse",
          fontSize: "0.9375rem",
        },
        "& th, & td": {
          px: 1.5,
          py: 1,
          textAlign: "left",
          verticalAlign: "top",
          borderBottom: `1px solid ${theme.vars.palette.divider}`,
          whiteSpace: "nowrap",
        },
        "& td": { whiteSpace: "normal", minWidth: 96 },
        "& th": { bgcolor: "action.hover", fontWeight: 600 },
        "& tr:last-child td": { borderBottom: 0 },
      })}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </Box>
  );
}

export default memo(Markdown);
