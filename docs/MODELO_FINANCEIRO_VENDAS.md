# Modelo de vendas e cálculos financeiros

## Estrutura existente

A migration `001_core_marketplace_sales.sql` já separa a operação em:

- `marketplace_contas`: origem da venda e identificação da conta do seller.
- `vendas`: pedido, status, datas, faturamento, frete e valor líquido informado pelo marketplace.
- `venda_itens`: produto/anúncio relacionado, SKU e nome históricos, quantidade, preço e custo unitário histórico.
- `venda_lancamentos`: taxas, créditos e outros lançamentos associados a uma venda.

A chave única de conta + pedido externo impede importar o mesmo pedido duas vezes para a mesma conta. Não foi necessário alterar nem executar a migration nesta etapa.

## Regras financeiras atuais

- **Faturamento dos itens:** `valor_itens_bruto`; usa `valor_total_bruto` como fallback apenas para registros legados sem o primeiro campo. O frete do cliente permanece separado.
- **Líquido do marketplace:** valor informado pela plataforma em `valor_liquido_marketplace`. Se vier nulo, tratamos como dado ausente, não como zero conhecido.
- **Custo dos produtos:** soma de `quantidade × custo_unitario_snapshot`. O custo atual do catálogo não substitui um custo histórico ausente.
- **Lucro bruto estimado:** faturamento dos itens menos o custo histórico dos produtos. Entra no cálculo somente uma venda cujos itens tenham custo histórico completo.
- **Margem de contribuição em reais:** líquido do marketplace menos custo histórico dos produtos. Também exige valor líquido e custos históricos completos.
- **Lucro líquido:** ainda não é calculado. Para isso, será necessário descontar impostos, anúncios, custos diretos adicionais e despesas operacionais, com regras próprias para evitar contar taxas duas vezes.

O dashboard agora avisa quantas vendas não têm custo histórico completo ou valor líquido. Esse aviso é necessário porque valores parciais não devem parecer resultados completos.

## Pontos a fechar antes de ampliar o financeiro

1. Definir a convenção de sinal de `venda_lancamentos.valor` — ou adicionar um campo explícito de débito/crédito — antes de somar taxas e créditos.
2. Definir categorias de lançamentos e indicar quais já estão incluídas no líquido informado pelo marketplace, evitando dupla contagem.
3. Ao cadastrar ou importar uma venda, copiar o custo atual para `custo_unitario_snapshot`. Se o custo não for conhecido, manter nulo e mostrar o pedido como incompleto.
4. Definir o tratamento de pedidos parcialmente reembolsados e de alterações de status.

Essas regras valem para as métricas internas do sistema. A confirmação final dos campos de cada marketplace acontecerá durante a integração, pois a composição do líquido e dos ajustes varia por canal.
