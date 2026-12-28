export function Disclaimer({ children }: { children?: React.ReactNode }) {
  return <p className="border-l-2 border-line-strong pl-3 text-xs text-muted">{children ?? "Rankings reflect past on-chain activity and aren't investment advice."}</p>;
}
