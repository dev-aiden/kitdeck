cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.9.3"
  sha256 arm:   "1946e0770d62f8e1840b6e5dc85bc54d2b984e469234d4874a25b2d009b915d3",
         intel: "a07fab030e130b09544f6c715e61836a264bbba443698388fad8991a4b40ba93"

  url "https://github.com/reynrhq/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/reynrhq/reynr"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Reynr.app"

  zap trash: [
    "~/.reynr",
    "~/Library/Application Support/dev.aiden.reynr",
    "~/Library/Caches/dev.aiden.reynr",
    "~/Library/Preferences/dev.aiden.reynr.plist",
  ]
end
