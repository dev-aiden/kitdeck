cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.5.7"
  sha256 arm:   "4cb0312c1984c7f9670bc930e4d7b2df181d0b40154b8408c02ddac08327bfc1",
         intel: "e461b4a65c2b056fb75e4902f68843bc79a18887022fd4feb5d0d16f5f9504b6"

  url "https://github.com/dev-aiden/kitdeck/releases/download/v#{version}/Kitdeck_#{version}_#{arch}.dmg"
  name "Kitdeck"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/dev-aiden/kitdeck"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Kitdeck.app"

  zap trash: [
    "~/.kitdeck",
    "~/Library/Application Support/dev.aiden.kitdeck",
    "~/Library/Caches/dev.aiden.kitdeck",
    "~/Library/Preferences/dev.aiden.kitdeck.plist",
  ]
end
