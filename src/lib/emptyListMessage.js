// 在庫一覧が0件のときの案内文(第99課題)。
// 絞り込んで0件なのに「登録がない」と出すと、在庫が消えたように読めるので分ける。
export function emptyListMessage(searchText, category) {
  return searchText || category ? '条件に合う商品がありません。' : '登録された商品がありません。'
}
